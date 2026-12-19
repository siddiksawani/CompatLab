import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { Worker } from "node:worker_threads";

import { PreparationError } from "@compatlab/engine";

export async function readBoundedFile(
  path: string,
  maxBytes: number,
  growing = false,
): Promise<Buffer> {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ELOOP") reject("A protocol file must not be a symlink.");
    throw error;
  });
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes)
      throw new PreparationError("preparation_limit_exceeded", "Expected a bounded regular file.");
    const buffer = Buffer.alloc(stat.size + (growing ? 0 : 1));
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (growing && size !== stat.size) throw new TypeError("Checkpoint shrank during read.");
    if (size > maxBytes || size > stat.size)
      throw new PreparationError("preparation_limit_exceeded", "The file grew while being read.");
    return buffer.subarray(0, size);
  } finally {
    await file.close();
  }
}

export type TreeEntry = {
  path: string;
  kind: "directory" | "file" | "symlink";
  bytes: number;
  executable: boolean;
  target?: string;
};
export type TreeInspection = { bytes: number; entries: TreeEntry[]; digest: string };

function reject(message: string): never {
  throw new PreparationError("archive_rejected", message);
}

export type InspectionRequest = {
  root: string;
  limits: { bytes: number; files: number };
  cancel: Int32Array;
};
export type InspectionReply =
  | { result: TreeInspection }
  | { classification: PreparationError["classification"]; message: string }
  | { error: Error; code: string | undefined };

// Serialize walks on one reusable thread. Never cache a digest between assignments.
let thread: Worker | undefined;
let idle: NodeJS.Timeout | undefined;
let queue = Promise.resolve();
export async function inspectTree(
  root: string,
  limits = { bytes: 512 * 1024 * 1024, files: 50_000 },
  signal?: AbortSignal,
): Promise<TreeInspection> {
  signal?.throwIfAborted();
  const task = queue.then(() => inspect(root, limits, signal));
  queue = task.then(
    () => {},
    () => {},
  );
  return task;
}
async function inspect(root: string, limits: InspectionRequest["limits"], signal?: AbortSignal) {
  signal?.throwIfAborted();
  clearTimeout(idle);
  // Use the built module in both the CLI and source-based test runner.
  thread ??= new Worker(new URL("../../dist/preparation/tree-worker.js", import.meta.url));
  const worker = thread;
  worker.ref();
  const cancel = new Int32Array(new SharedArrayBuffer(4));
  const abort = () => Atomics.store(cancel, 0, 1);
  signal?.addEventListener("abort", abort, { once: true });
  const response = Promise.withResolvers<InspectionReply>();
  const exited = () => response.reject(new Error("Workspace inspection thread exited."));
  worker.once("message", response.resolve);
  const failed = (error: Error) => {
    thread = undefined;
    response.reject(error);
  };
  worker.once("error", failed);
  worker.once("exit", exited);
  try {
    worker.postMessage({ root, limits, cancel } satisfies InspectionRequest);
    const reply = await response.promise;
    signal?.throwIfAborted();
    if ("result" in reply) return reply.result;
    if ("classification" in reply) throw new PreparationError(reply.classification, reply.message);
    throw Object.assign(reply.error, { code: reply.code });
  } finally {
    worker.off("message", response.resolve);
    worker.off("error", failed);
    worker.off("exit", exited);
    signal?.removeEventListener("abort", abort);
    if (worker.threadId === -1 || thread !== worker) thread = undefined;
    else {
      worker.unref();
      idle = setTimeout(() => {
        thread = undefined;
        void worker.terminate();
      }, 30000).unref();
    }
  }
}
