import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync as lstat,
  openSync as open,
  readdirSync as readdir,
  readlinkSync as readlink,
  readSync,
  realpathSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parentPort } from "node:worker_threads";
import { PreparationError } from "@compatlab/engine";
import type { InspectionReply, InspectionRequest, TreeEntry, TreeInspection } from "./files.js";

const realpath = realpathSync.native;
parentPort?.on("message", ({ root, limits, cancel }: InspectionRequest) => {
  let reply: InspectionReply;
  try {
    reply = { result: inspectTree(root, limits, cancel) };
  } catch (error) {
    if (error instanceof PreparationError)
      reply = { classification: error.classification, message: error.message };
    else
      reply = {
        error: error instanceof Error ? error : new Error("Workspace inspection failed."),
        code: (error as NodeJS.ErrnoException)?.code,
      };
  }
  parentPort?.postMessage(reply);
});

function inspectTree(
  root: string,
  limits = { bytes: 512 * 1024 * 1024, files: 50_000 },
  cancel: Int32Array,
): TreeInspection {
  const chunk = Buffer.alloc(64 * 1024);
  const actualRoot = realpath(root);
  if (!lstat(root).isDirectory()) reject("The workspace must be a real directory.");
  const queue = [""];
  const entries: TreeEntry[] = [];
  const inodes = new Map<string, { expected: number; observed: number }>();
  const hash = createHash("sha256");
  let bytes = 0;
  while (queue.length) {
    if (Atomics.load(cancel, 0)) throw new Error("Inspection aborted.");
    const directory = queue.pop();
    if (directory === undefined) break;
    const names = readdir(join(actualRoot, directory)).sort();
    if (entries.length + names.length > limits.files) limit();
    for (const name of names) {
      if (Atomics.load(cancel, 0)) throw new Error("Inspection aborted.");
      const path = directory ? `${directory}/${name}` : name;
      if (path.length > 4096 || path.split("/").length > 64)
        reject("Workspace paths exceed the supported depth.");
      const absolute = join(actualRoot, path);
      const stat = lstat(absolute);
      let entry: TreeEntry;
      if (stat.isDirectory()) {
        entry = { path, kind: "directory", bytes: 0, executable: true };
        queue.push(path);
      } else if (stat.isSymbolicLink()) {
        const target = readlink(absolute);
        if (isAbsolute(target) || !inside(actualRoot, resolve(dirname(absolute), target)))
          reject("A symlink escapes the workspace.");
        let resolved: string;
        try {
          resolved = realpath(absolute);
        } catch {
          reject("A symlink is dangling or cyclic.");
        }
        if (!inside(actualRoot, resolved)) reject("A symlink resolves outside the workspace.");
        entry = {
          path,
          kind: "symlink",
          bytes: Buffer.byteLength(target),
          executable: false,
          target,
        };
      } else if (stat.isFile()) {
        entry = { path, kind: "file", bytes: stat.size, executable: (stat.mode & 0o111) !== 0 };
        const key = `${stat.dev}:${stat.ino}`;
        const inode = inodes.get(key) ?? { expected: stat.nlink, observed: 0 };
        inode.observed++;
        inodes.set(key, inode);
      } else reject("Special files are not allowed in a workspace.");
      bytes += entry.bytes;
      if (bytes > limits.bytes || entries.length >= limits.files) limit();
      entries.push(entry);
      hash.update(JSON.stringify(entry)).update("\n");
      if (entry.kind === "file") {
        const file = open(
          absolute,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        );
        try {
          const opened = fstatSync(file);
          if (
            !opened.isFile() ||
            opened.ino !== stat.ino ||
            opened.dev !== stat.dev ||
            opened.size !== stat.size
          )
            reject("The stopped workspace changed during inspection.");

          let read = 0;
          while (read < stat.size) {
            if (Atomics.load(cancel, 0)) throw new Error("Inspection aborted.");
            const bytesRead = readSync(
              file,
              chunk,
              0,
              Math.min(chunk.length, stat.size - read),
              null,
            );
            if (!bytesRead) reject("The stopped workspace changed during inspection.");
            hash.update(chunk.subarray(0, bytesRead));
            read += bytesRead;
          }
        } finally {
          closeSync(file);
        }
        hash.update("\n");
      }
    }
  }
  if ([...inodes.values()].some((inode) => inode.expected !== inode.observed))
    reject("A hard link points outside the workspace.");
  return { bytes, entries, digest: hash.digest("hex") };
}

function inside(root: string, path: string): boolean {
  const local = relative(root, path);
  return local !== ".." && !local.startsWith(`..${sep}`) && !isAbsolute(local);
}
function reject(message: string): never {
  throw new PreparationError("archive_rejected", message);
}
function limit(): never {
  throw new PreparationError(
    "preparation_limit_exceeded",
    "The installed tree exceeds its file or byte limit.",
  );
}
