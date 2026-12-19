import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { INDEXNOW_KEY, INDEXNOW_KEY_PATH } from "./indexnow-key.js";

export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
export const INDEXNOW_DEFAULT_ORIGIN = "https://compatlab.me";
export const INDEXNOW_BATCH_LIMIT = 10_000;
export const INDEXNOW_INVENTORY_LIMIT = 200_000;
const INDEXNOW_CHILD_LIMIT = 256;
const INDEXNOW_STATE_BYTES = 64 * 1024 * 1024;
const INDEXNOW_DEADLINE_MS = 120_000;
const INDEXNOW_FETCH_TIMEOUT_MS = 15_000;
const INDEXNOW_RESPONSE_BYTES = 16 * 1024 * 1024;
const USER_AGENT = "CompatLab-IndexNow/1";

const stateSchema = z.strictObject({
  version: z.literal(1),
  urls: z.record(z.string().min(1).max(2048), z.string().max(64).nullable()),
});
export type IndexNowState = { version: 1; urls: Record<string, string | null> };

export type IndexNowRunOptions = {
  statePath: string;
  origin?: string;
  full?: boolean;
  dryRun?: boolean;
  fetch?: typeof fetch;
  endpoint?: string;
  signal?: AbortSignal;
};

export type IndexNowBatch = { count: number; status: number };

export type IndexNowRunResult = {
  origin: string;
  statePath: string;
  mode: "full" | "changed";
  dryRun: boolean;
  total: number;
  changed: number;
  removed: number;
  submitted: number;
  batches: IndexNowBatch[];
  stateUpdated: boolean;
  urls?: string[];
};

function indexNowOrigin(input: string) {
  const url = new URL(z.url().parse(input));
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new TypeError(
      "IndexNow requires an HTTPS origin without credentials, path, query or fragment.",
    );
  return url.origin;
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function unescapeXml(value: string) {
  if (/&(?!(?:amp|lt|gt|quot|apos);)/.test(value)) throw new Error("Unexpected sitemap entity.");
  return value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => entities[name] ?? "");
}

export function parseSitemapIndex(xml: string): string[] {
  const match =
    /^\s*(?:<\?xml[^?]*\?>\s*)?<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">([\s\S]*)<\/sitemapindex>\s*$/.exec(
      xml,
    );
  if (!match) throw new Error("Unexpected sitemap index format.");
  const body = match[1] ?? "";
  const entry = /<sitemap><loc>([^<]*)<\/loc><\/sitemap>/g;
  const locs = [...body.matchAll(entry)].map((found) => unescapeXml(found[1] ?? ""));
  if (body.replace(entry, "").trim() !== "" || !locs.length || locs.length > INDEXNOW_CHILD_LIMIT)
    throw new Error("Unexpected sitemap index entries.");
  return locs;
}

export function parseUrlSet(xml: string): { url: string; lastmod: string | null }[] {
  const match =
    /^\s*(?:<\?xml[^?]*\?>\s*)?<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">([\s\S]*)<\/urlset>\s*$/.exec(
      xml,
    );
  if (!match) throw new Error("Unexpected sitemap format.");
  const body = match[1] ?? "";
  const entry = /<url><loc>([^<]*)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?<\/url>/g;
  const urls = [...body.matchAll(entry)].map((found) => ({
    url: unescapeXml(found[1] ?? ""),
    lastmod: found[2] === undefined ? null : unescapeXml(found[2]),
  }));
  if (body.replace(entry, "").trim() !== "") throw new Error("Unexpected sitemap entries.");
  return urls;
}

async function fetchXml(fetchImpl: typeof fetch, url: string, signal: AbortSignal) {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { accept: "application/xml", "user-agent": USER_AGENT },
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(INDEXNOW_FETCH_TIMEOUT_MS)]),
    });
  } catch {
    throw new Error(`Could not read ${url} for IndexNow.`);
  }
  if (response.status !== 200)
    throw new Error(`IndexNow sitemap read at ${url} returned HTTP ${response.status}.`);
  const text = await response.text();
  if (text.length > INDEXNOW_RESPONSE_BYTES)
    throw new Error(`IndexNow sitemap at ${url} exceeds the response limit.`);
  return text;
}

export async function indexNowInventory(
  originInput: string,
  fetchImpl: typeof fetch = fetch,
  signal: AbortSignal = new AbortController().signal,
) {
  const origin = indexNowOrigin(originInput);
  const children = parseSitemapIndex(await fetchXml(fetchImpl, `${origin}/sitemap.xml`, signal));
  const seen = new Set<string>();
  for (const child of children) {
    const parsed = new URL(child);
    if (
      parsed.origin !== origin ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      !/^\/sitemaps\/[a-z0-9-]+\.xml$/.test(parsed.pathname)
    )
      throw new Error("Sitemap index lists an invalid child location.");
    if (seen.has(child)) throw new Error("Sitemap index lists a duplicate child.");
    seen.add(child);
  }
  const urls = new Map<string, string | null>();
  for (const child of children) {
    for (const entry of parseUrlSet(await fetchXml(fetchImpl, child, signal))) {
      const url = new URL(entry.url);
      if (
        url.origin !== origin ||
        url.username ||
        url.password ||
        url.hash ||
        url.href !== entry.url
      )
        throw new Error("Sitemap lists a URL outside the public origin.");
      if (!urls.has(entry.url)) urls.set(entry.url, entry.lastmod);
      if (urls.size > INDEXNOW_INVENTORY_LIMIT)
        throw new Error("IndexNow inventory exceeds the URL limit.");
    }
  }
  return { origin, urls };
}

export async function loadIndexNowState(path: string): Promise<IndexNowState> {
  let text: string;
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > INDEXNOW_STATE_BYTES)
      throw new Error("IndexNow state must be a bounded regular file.");
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, urls: {} };
    throw error;
  }
  const state = stateSchema.parse(JSON.parse(text)) as IndexNowState;
  if (Object.keys(state.urls).length > INDEXNOW_INVENTORY_LIMIT)
    throw new Error("IndexNow state exceeds the URL limit.");
  return state;
}

export async function saveIndexNowState(
  path: string,
  urls: Map<string, string | null>,
): Promise<void> {
  const entries = [...urls.entries()].sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  const body = `${JSON.stringify({ version: 1, urls: Object.fromEntries(entries) })}\n`;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, body, { flag: "wx", mode: 0o600 });
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

export function indexNowChanges(
  previous: Record<string, string | null>,
  current: Map<string, string | null>,
  full = false,
) {
  const changed: string[] = [];
  for (const [url, lastmod] of current) {
    if (full || !Object.hasOwn(previous, url) || previous[url] !== lastmod) changed.push(url);
  }
  let removed = 0;
  for (const url of Object.keys(previous)) if (!current.has(url)) removed++;
  return { changed, removed };
}

function assertSubmittable(urls: readonly string[], origin: string) {
  for (const entry of urls) {
    const url = new URL(entry);
    if (url.origin !== origin || url.username || url.password || url.hash || url.href !== entry)
      throw new Error("Refusing to submit a URL outside the public origin.");
  }
}

export async function submitIndexNow(
  urls: readonly string[],
  options: { origin: string; fetch?: typeof fetch; endpoint?: string; signal?: AbortSignal },
): Promise<IndexNowBatch[]> {
  const origin = indexNowOrigin(options.origin);
  assertSubmittable(urls, origin);
  const fetchImpl = options.fetch ?? fetch;
  const batches: IndexNowBatch[] = [];
  for (let offset = 0; offset < urls.length; offset += INDEXNOW_BATCH_LIMIT) {
    const urlList = urls.slice(offset, offset + INDEXNOW_BATCH_LIMIT);
    const response = await fetchImpl(options.endpoint ?? INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8", "user-agent": USER_AGENT },
      body: JSON.stringify({
        host: new URL(origin).host,
        key: INDEXNOW_KEY,
        keyLocation: `${origin}${INDEXNOW_KEY_PATH}`,
        urlList,
      }),
      redirect: "error",
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (response.status !== 200 && response.status !== 202) {
      const retryAfter = response.headers.get("retry-after");
      const detail = (await response.text().catch(() => ""))
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 200);
      throw new Error(
        `IndexNow rejected ${urlList.length} URLs with HTTP ${response.status}${retryAfter ? ` (retry after ${retryAfter})` : ""}${detail ? `: ${detail}` : ""}.`,
      );
    }
    batches.push({ count: urlList.length, status: response.status });
  }
  return batches;
}

export async function runIndexNow(options: IndexNowRunOptions): Promise<IndexNowRunResult> {
  const statePath = z.string().trim().min(1).max(1024).parse(options.statePath);
  if (!statePath.startsWith("/")) throw new TypeError("IndexNow state path must be absolute.");
  const originInput = indexNowOrigin(options.origin ?? INDEXNOW_DEFAULT_ORIGIN);
  const fetchImpl = options.fetch ?? fetch;
  const full = options.full ?? false;
  const dryRun = options.dryRun ?? false;
  const outer = options.signal;
  const deadline = AbortSignal.timeout(INDEXNOW_DEADLINE_MS);
  const signal = outer ? AbortSignal.any([outer, deadline]) : deadline;
  const [{ origin, urls }, state] = await Promise.all([
    indexNowInventory(originInput, fetchImpl, signal),
    loadIndexNowState(statePath),
  ]);
  const { changed, removed } = indexNowChanges(state.urls, urls, full);
  const base: IndexNowRunResult = {
    origin,
    statePath,
    mode: full ? "full" : "changed",
    dryRun,
    total: urls.size,
    changed: changed.length,
    removed,
    submitted: 0,
    batches: [],
    stateUpdated: false,
  };
  if (dryRun) return { ...base, urls: changed };
  const batches = changed.length
    ? await submitIndexNow(changed, {
        origin,
        ...(options.fetch ? { fetch: options.fetch } : {}),
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        signal,
      })
    : [];
  await saveIndexNowState(statePath, urls);
  return { ...base, submitted: changed.length, batches, stateUpdated: true };
}
