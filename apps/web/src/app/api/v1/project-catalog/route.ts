import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { reportControlError } from "@compatlab/catalog/web";
import type { ProjectCatalog } from "../../../../components/project-catalog";
import { parsePublicIndex, peerHeader } from "../../../../components/public-index";
import { projectCatalog } from "../../../../server/project-catalog";

export const dynamic = "force-dynamic";
type Encoded = { body: string; etag: string; gzip: Uint8Array<ArrayBuffer> };
const encoded = new WeakMap<ProjectCatalog, Encoded>();
const withPeers = new WeakMap<ProjectCatalog, Encoded>();
function serialize(catalog: ProjectCatalog, includePeers: boolean) {
  const cache = includePeers ? withPeers : encoded;
  const existing = cache.get(catalog);
  if (existing) return existing;
  // Published 0.1 clients validate the exact v1 shape. Only send peer context on opt-in.
  const { peers, ...base } = catalog;
  const body = JSON.stringify(
    parsePublicIndex({ schemaVersion: 1, ...base, ...(includePeers && peers ? { peers } : {}) }),
  );
  const etag = `W/"${createHash("sha256").update(body).digest("hex")}"`;
  const value = { body, etag, gzip: new Uint8Array(gzipSync(body)) };
  cache.set(catalog, value);
  return value;
}

export async function GET(request: Request) {
  if (new URL(request.url).search)
    return Response.json(
      { error: "no_query_parameters" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  try {
    const { body, etag, gzip } = serialize(
      await projectCatalog(),
      request.headers.get(peerHeader) === "1",
    );
    const headers = new Headers({
      "cache-control": "public, no-cache, must-revalidate, no-transform",
      "content-type": "application/json; charset=utf-8",
      "x-robots-tag": "noindex",
      vary: `Accept-Encoding, ${peerHeader}`,
      etag,
    });
    if (
      request.headers
        .get("if-none-match")
        ?.split(",")
        .some((tag) => tag.trim() === "*" || tag.trim().replace(/^W\//, "") === etag.slice(2))
    )
      return new Response(null, { status: 304, headers });
    const compress = request.headers
      .get("accept-encoding")
      ?.split(",")
      .some((item) => /^gzip$/i.test(item.trim()));
    if (compress) headers.set("content-encoding", "gzip");
    return new Response(compress ? gzip : body, { headers });
  } catch {
    reportControlError("report_read_failed");
    return Response.json(
      { error: "catalog_unavailable" },
      { status: 503, headers: { "cache-control": "no-store", "retry-after": "5" } },
    );
  }
}
