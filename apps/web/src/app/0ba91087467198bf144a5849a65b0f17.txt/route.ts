import { INDEXNOW_KEY } from "@compatlab/catalog/web";

export const dynamic = "force-dynamic";

export function GET() {
  return new Response(INDEXNOW_KEY, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
