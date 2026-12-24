import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { reportControlError } from "@compatlab/catalog/web";
import type { ProjectCatalog } from "../../../../components/project-catalog";
import { parsePublicIndex } from "../../../../components/public-index";
import { projectCatalog } from "../../../../server/project-catalog";

export const dynamic = "force-dynamic";
const encoded = new WeakMap<
  ProjectCatalog,
  { body: string; etag: string; gzip: Uint8Array<ArrayBuffer> }
>();

function serialize(catalog: ProjectCatalog) {
  const existing = encoded.get(catalog);
  if (existing) return existing;
  const body = JSON.stringify(parsePublicIndex({ schemaVersion: 1, ...catalog }));
  const etag = `W/"${createHash("sha256").update(body).digest("hex")}"`;
  const value = { body, etag, gzip: new Uint8Array(gzipSync(body)) };
  encoded.set(catalog, value);
  return value;
}

export async function GET(request: Request) {
  if (new URL(request.url).search)
    return Response.json(
      { error: "no_query_parameters" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  try {
    const { body, etag, gzip } = serialize(await projectCatalog());
    const headers = new Headers({
      "cache-control": "public, no-cache, must-revalidate, no-transform",
      "content-type": "application/json; charset=utf-8",
      "x-robots-tag": "noindex",
      vary: "Accept-Encoding",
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
