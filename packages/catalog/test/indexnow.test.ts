import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  indexNowChanges,
  indexNowInventory,
  parseSitemapIndex,
  parseUrlSet,
  runIndexNow,
  submitIndexNow,
} from "../src/public/indexnow.js";
import { INDEXNOW_KEY, INDEXNOW_KEY_PATH } from "../src/public/indexnow-key.js";

const origin = "https://compatlab.me";
const header = '<?xml version="1.0" encoding="UTF-8"?>\n';
const indexXml = (...children: string[]) =>
  `${header}<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${children.map((loc) => `<sitemap><loc>${loc}</loc></sitemap>`).join("")}</sitemapindex>`;
const urlSetXml = (...entries: { url: string; lastmod?: string }[]) =>
  `${header}<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries
    .map(
      ({ url, lastmod }) =>
        `<url><loc>${url}</loc>${lastmod === undefined ? "" : `<lastmod>${lastmod}</lastmod>`}</url>`,
    )
    .join("")}</urlset>`;

type Post = { url: string; body: unknown; init: RequestInit };

function route(body: string, status = 200) {
  return () =>
    new Response(body, { status, headers: { "content-type": "application/xml; charset=utf-8" } });
}

function requestUrl(input: string | URL | Request) {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function fakeFetch(routes: Record<string, () => Response>, posts: Post[] = []) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = requestUrl(input);
    if (init?.method === "POST") {
      posts.push({ url, body: JSON.parse(String(init.body)), init });
      return new Response(null, { status: 200 });
    }
    return (routes[url] ?? (() => new Response("missing", { status: 404 })))();
  }) as typeof fetch;
}

const temporaryDirectories: string[] = [];
async function temporaryState() {
  const directory = await mkdtemp(join(tmpdir(), "compatlab-indexnow-"));
  temporaryDirectories.push(directory);
  return { directory, statePath: join(directory, "indexnow-urls.json") };
}
afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })),
  );
});

describe("IndexNow key file", () => {
  it("uses a root-level text key file whose name matches the key", () => {
    expect(INDEXNOW_KEY).toMatch(/^[a-zA-Z0-9-]{8,128}$/);
    expect(INDEXNOW_KEY_PATH).toBe(`/${INDEXNOW_KEY}.txt`);
  });
});

describe("sitemap parsing", () => {
  it("parses the sitemap index and URL sets emitted by the site", () => {
    expect(
      parseSitemapIndex(indexXml(`${origin}/sitemaps/pages.xml`, `${origin}/sitemaps/0.xml`)),
    ).toEqual([`${origin}/sitemaps/pages.xml`, `${origin}/sitemaps/0.xml`]);
    expect(
      parseUrlSet(
        urlSetXml(
          { url: `${origin}/` },
          { url: `${origin}/reports/a`, lastmod: "2026-12-16T15:04:00.000Z" },
          { url: `${origin}/npm/@scope/name/1.0.0%2Bbuild` },
        ),
      ),
    ).toEqual([
      { url: `${origin}/`, lastmod: null },
      { url: `${origin}/reports/a`, lastmod: "2026-12-16T15:04:00.000Z" },
      { url: `${origin}/npm/@scope/name/1.0.0%2Bbuild`, lastmod: null },
    ]);
    expect(parseUrlSet(urlSetXml())).toEqual([]);
  });

  it("rejects unexpected XML, unknown entities and out-of-scope locations", async () => {
    for (const invalid of [
      "",
      "<html></html>",
      indexXml(),
      `${indexXml(`${origin}/sitemaps/0.xml`)}extra`,
    ])
      expect(() => parseSitemapIndex(invalid)).toThrow();
    expect(() => parseUrlSet(urlSetXml({ url: "https://compatlab.me/&unknown;" }))).toThrow();
    expect(() =>
      parseUrlSet('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url/></urlset>'),
    ).toThrow();
    const foreignUrl = fakeFetch({
      [`${origin}/sitemap.xml`]: route(indexXml(`${origin}/sitemaps/0.xml`)),
      [`${origin}/sitemaps/0.xml`]: route(urlSetXml({ url: "https://other.example/" })),
    });
    await expect(indexNowInventory(origin, foreignUrl)).rejects.toThrow(
      "outside the public origin",
    );
    const foreignChild = fakeFetch({
      [`${origin}/sitemap.xml`]: route(indexXml(`${origin}/elsewhere/0.xml`)),
    });
    await expect(indexNowInventory(origin, foreignChild)).rejects.toThrow("invalid child");
    const duplicateChild = fakeFetch({
      [`${origin}/sitemap.xml`]: route(
        indexXml(`${origin}/sitemaps/0.xml`, `${origin}/sitemaps/0.xml`),
      ),
    });
    await expect(indexNowInventory(origin, duplicateChild)).rejects.toThrow("duplicate child");
    await expect(
      indexNowInventory(
        origin,
        fakeFetch({ [`${origin}/sitemap.xml`]: () => new Response("busy", { status: 503 }) }),
      ),
    ).rejects.toThrow("HTTP 503");
    await expect(indexNowInventory("http://compatlab.me", fakeFetch({}))).rejects.toThrow();
  });
});

describe("sitemap diff and submission", () => {
  it("submits only new URLs and changed lastmod values, then remembers them", async () => {
    const { statePath } = await temporaryState();
    const routes: Record<string, () => Response> = {
      [`${origin}/sitemap.xml`]: route(
        indexXml(`${origin}/sitemaps/pages.xml`, `${origin}/sitemaps/0.xml`),
      ),
      [`${origin}/sitemaps/pages.xml`]: route(
        urlSetXml({ url: `${origin}/` }, { url: `${origin}/articles/mcp`, lastmod: "2026-11-13" }),
      ),
      [`${origin}/sitemaps/0.xml`]: route(
        urlSetXml({ url: `${origin}/reports/a`, lastmod: "2026-12-15" }),
      ),
    };
    const posts: Post[] = [];
    const fetch = fakeFetch(routes, posts);

    const initial = await runIndexNow({ statePath, origin, fetch });
    expect(initial).toMatchObject({
      mode: "changed",
      total: 3,
      changed: 3,
      removed: 0,
      submitted: 3,
      batches: [{ count: 3, status: 200 }],
      stateUpdated: true,
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]?.url).toBe("https://api.indexnow.org/indexnow");
    expect(posts[0]?.body).toEqual({
      host: "compatlab.me",
      key: INDEXNOW_KEY,
      keyLocation: `${origin}${INDEXNOW_KEY_PATH}`,
      urlList: [`${origin}/`, `${origin}/articles/mcp`, `${origin}/reports/a`],
    });
    expect(JSON.parse(await readFile(statePath, "utf8"))).toEqual({
      version: 1,
      urls: {
        [`${origin}/`]: null,
        [`${origin}/articles/mcp`]: "2026-11-13",
        [`${origin}/reports/a`]: "2026-12-15",
      },
    });

    const repeat = await runIndexNow({ statePath, origin, fetch });
    expect(repeat).toMatchObject({ total: 3, changed: 0, submitted: 0, batches: [] });
    expect(posts).toHaveLength(1);

    routes[`${origin}/sitemaps/pages.xml`] = route(
      urlSetXml(
        { url: `${origin}/` },
        { url: `${origin}/articles/mcp`, lastmod: "2026-11-13" },
        { url: `${origin}/articles/new` },
      ),
    );
    routes[`${origin}/sitemaps/0.xml`] = route(
      urlSetXml({ url: `${origin}/reports/a`, lastmod: "2026-12-16" }),
    );
    const updated = await runIndexNow({ statePath, origin, fetch });
    expect(updated).toMatchObject({ total: 4, changed: 2, removed: 0, submitted: 2 });
    expect(posts[1]?.body).toMatchObject({
      urlList: [`${origin}/articles/new`, `${origin}/reports/a`],
    });

    routes[`${origin}/sitemaps/0.xml`] = route(urlSetXml());
    const removed = await runIndexNow({ statePath, origin, fetch });
    expect(removed).toMatchObject({ total: 3, changed: 0, removed: 1, submitted: 0 });
    expect(posts).toHaveLength(2);
    expect(JSON.parse(await readFile(statePath, "utf8")).urls).not.toHaveProperty(
      `${origin}/reports/a`,
    );
    expect((await stat(statePath)).mode & 0o777).toBe(0o600);
  });

  it("supports full resubmission and dry runs without side effects", async () => {
    const { statePath } = await temporaryState();
    const routes = {
      [`${origin}/sitemap.xml`]: route(indexXml(`${origin}/sitemaps/0.xml`)),
      [`${origin}/sitemaps/0.xml`]: route(urlSetXml({ url: `${origin}/a`, lastmod: "1" })),
    };
    const posts: Post[] = [];
    const fetch = fakeFetch(routes, posts);
    const dry = await runIndexNow({ statePath, origin, fetch, dryRun: true });
    expect(dry).toEqual({
      origin,
      statePath,
      mode: "changed",
      dryRun: true,
      total: 1,
      changed: 1,
      removed: 0,
      submitted: 0,
      batches: [],
      stateUpdated: false,
      urls: [`${origin}/a`],
    });
    expect(posts).toHaveLength(0);
    await expect(stat(statePath)).rejects.toMatchObject({ code: "ENOENT" });

    await runIndexNow({ statePath, origin, fetch });
    const full = await runIndexNow({ statePath, origin, fetch, full: true });
    expect(full).toMatchObject({ mode: "full", changed: 1, submitted: 1 });
    expect(posts).toHaveLength(2);
  });

  it("batches large submissions and rejects failures without changing state", async () => {
    const urls = Array.from({ length: 10_001 }, (_, index) => `${origin}/p/${index}`);
    const posts: Post[] = [];
    const batches = await submitIndexNow(urls, {
      origin,
      fetch: fakeFetch({}, posts),
      endpoint: "https://indexnow.example/indexnow",
    });
    expect(batches).toEqual([
      { count: 10_000, status: 200 },
      { count: 1, status: 200 },
    ]);
    expect(posts.map((post) => (post.body as { urlList: string[] }).urlList.length)).toEqual([
      10_000, 1,
    ]);
    expect(posts[0]?.url).toBe("https://indexnow.example/indexnow");
    await expect(
      submitIndexNow([`${origin}/a`, "https://other.example/b"], {
        origin,
        fetch: fakeFetch({}, []),
      }),
    ).rejects.toThrow("outside the public origin");
    await expect(
      submitIndexNow([`${origin}/a`], {
        origin,
        fetch: async () =>
          new Response("slow down", { status: 429, headers: { "retry-after": "600" } }),
      }),
    ).rejects.toThrow("HTTP 429 (retry after 600): slow down");
    await expect(
      submitIndexNow([`${origin}/a`], {
        origin,
        fetch: async () => new Response("bad key", { status: 403 }),
      }),
    ).rejects.toThrow("HTTP 403: bad key");

    const { statePath } = await temporaryState();
    const routes = {
      [`${origin}/sitemap.xml`]: route(indexXml(`${origin}/sitemaps/0.xml`)),
      [`${origin}/sitemaps/0.xml`]: route(urlSetXml({ url: `${origin}/a` })),
    };
    const rejected = (async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") return new Response("rejected", { status: 422 });
      return routes[requestUrl(input) as keyof typeof routes]();
    }) as typeof fetch;
    await expect(runIndexNow({ statePath, origin, fetch: rejected })).rejects.toThrow("HTTP 422");
    await expect(stat(statePath)).rejects.toMatchObject({ code: "ENOENT" });

    await writeFile(statePath, "not json");
    await expect(runIndexNow({ statePath, origin, fetch: fakeFetch(routes) })).rejects.toThrow();
    await expect(
      runIndexNow({ statePath: "relative.json", origin, fetch: fakeFetch(routes) }),
    ).rejects.toThrow("absolute");
  });

  it("detects additions, changes and removals from a previous state map", () => {
    expect(
      indexNowChanges(
        { [`${origin}/a`]: null, [`${origin}/b`]: "1" },
        new Map([[`${origin}/b`, "1"]]),
      ),
    ).toEqual({ changed: [], removed: 1 });
    expect(indexNowChanges({ [`${origin}/a`]: "1" }, new Map([[`${origin}/a`, "2"]]))).toEqual({
      changed: [`${origin}/a`],
      removed: 0,
    });
    expect(indexNowChanges({}, new Map([[`${origin}/a`, null]]))).toEqual({
      changed: [`${origin}/a`],
      removed: 0,
    });
  });
});
