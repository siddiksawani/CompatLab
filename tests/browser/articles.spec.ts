import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectResponsiveLayout, fixture } from "./helpers.js";

const articlePath = "/articles/npm-package-compatibility-node-bun-deno";
const mcpArticlePath = "/articles/mcp-npm-compatibility-ai-agents";
const migrationPath = "/articles/node-to-bun-deno-dependency-checklist";
const studyPath = "/articles/npm-loading-study-2026-11";

test("links the loading study and package checker in the initial HTML", async ({ request }) => {
  const home = await (await request.get("/")).text();
  expect(home).toContain(`href="${studyPath}">How 100 npm packages load`);
  const original = await (await request.get(articlePath)).text();
  expect(original).toContain(`href="${studyPath}">November study of 100 npm packages`);
  const study = await (await request.get(studyPath)).text();
  expect(study).toContain('href="/">CompatLab npm compatibility checker</a>');
});

test("links the migration checklist and its exact-version evidence without JavaScript", async ({
  browser,
  baseURL,
  page: interactive,
  request,
}) => {
  if (!baseURL) throw new Error("Browser test base URL is required.");
  const before: unknown = await (await fixture(request, "counts")).json();
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("/npm/compatibility");
    await page
      .getByRole("link", { name: "Dependency checklist for moving to Bun or Deno" })
      .click();
    const url = page.url();
    expect(new URL(url).pathname).toBe(migrationPath);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", url);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Node.js to Bun or Deno: an npm dependency checklist",
    );
    const data = JSON.parse(
      (await page.locator('script[type="application/ld+json"]').first().textContent()) ?? "{}",
    );
    expect(data).toMatchObject({ "@type": "Article", mainEntityOfPage: url });
    expect(data.citation).toHaveLength(4);
    for (const citation of data.citation) {
      await expect(page.locator(`article a[href="${new URL(citation).pathname}"]`)).toBeVisible();
    }
    for (const path of [
      "/npm/axios/1.20.0",
      "/npm/zod/4.6.7",
      "/npm/sharp/0.35.5",
      "/npm/@grpc/grpc-js/1.14.6",
    ]) {
      await expect(page.locator(`article a[href="${path}"]`)).toBeVisible();
    }
    await expect(page.getByRole("article")).toContainText("without calling exports");
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expectResponsiveLayout(page);
    }
    for (const path of ["/sitemaps/pages.xml", "/index.md", "/llms.txt"]) {
      expect(await (await request.get(path)).text()).toContain(url);
    }
    await page.goto("/");
    await expect(page.locator(`.article-callout a[href="${migrationPath}"]`)).toBeVisible();
    await interactive.goto(migrationPath);
    expect((await new AxeBuilder({ page: interactive }).analyze()).violations).toEqual([]);
    expect(await (await fixture(request, "counts")).json()).toEqual(before);
  } finally {
    await context.close();
  }
});

test("MCP guide is discoverable and explains evidence without starting scans", async ({
  page,
  request,
}) => {
  const before: unknown = await (await fixture(request, "counts")).json();
  await page.goto("/api");
  await page.getByRole("link", { name: "MCP setup and AI agent usage guide" }).click();
  await expect(page).toHaveURL(new RegExp(`${mcpArticlePath}$`));
  const url = page.url();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", url);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "article");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /Claude Code, Cursor or Codex/,
  );
  const data = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ?? "[]",
  );
  expect(data[0]).toMatchObject({
    "@type": "Article",
    mainEntityOfPage: url,
    datePublished: "2026-10-09",
    headline: await page.getByRole("heading", { level: 1 }).textContent(),
  });
  expect(data[1]["@type"]).toBe("BreadcrumbList");
  expect(data[1].itemListElement.at(-1).item).toBe(url);
  expect(data[0].citation).toHaveLength(3);
  for (const citation of data[0].citation) {
    await expect(
      page.locator(`article a[href="${new URL(citation).pathname}"]`).first(),
    ).toBeVisible();
  }
  await expect(page.getByRole("article")).toContainText("They do not start scans");
  await expect(page.getByRole("article")).toContainText("matchesCurrentMatrix");
  await expect(page.getByRole("article")).toContainText("no eligible recorded evidence");
  await expect(page.getByRole("article")).toContainText("Do not submit scans automatically");
  for (const path of ["/sitemaps/pages.xml", "/index.md", "/llms.txt"]) {
    expect(await (await request.get(path)).text()).toContain(url);
  }
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Articles", exact: true })
    .click();
  await expect(
    page
      .locator(".article-list-item")
      .filter({ has: page.locator(`a[href="${mcpArticlePath}"]`) })
      .locator("time"),
  ).toHaveText("October 9, 2026");
  await expect(
    page
      .locator(".article-list-item")
      .filter({ has: page.locator(`a[href="${articlePath}"]`) })
      .locator("time"),
  ).toHaveText("October 5, 2026");
  await page.goto("/");
  const heroLink = page
    .locator(".hero")
    .getByRole("link", { name: "Connect an AI agent with MCP" });
  await expect(heroLink).toBeVisible();
  await expect(heroLink).toHaveAttribute("href", mcpArticlePath);
  expect(await (await fixture(request, "counts")).json()).toEqual(before);
});

test("discovers the original article and exposes its evidence without admitting scans", async ({
  page,
  request,
}) => {
  const before: unknown = await (await fixture(request, "counts")).json();
  await page.goto("/");
  await page.locator(`.article-callout a[href="${articlePath}"]`).click();
  await expect(page).toHaveURL(new RegExp(`${articlePath}$`));
  const url = page.url();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", url);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "article");
  const data = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ?? "{}",
  );
  expect(data.mainEntityOfPage).toBe(url);
  expect(data.headline).toBe(await page.getByRole("heading", { level: 1 }).textContent());
  expect(data.datePublished).toBe("2026-10-05");
  expect(data.dateModified).toBe("2026-11-13");
  await expect(page.getByRole("complementary", { name: "Article correction" })).toContainText(
    "this was not a rescan",
  );
  const results = page.getByRole("region", { name: "Package loading results", exact: true });
  await expect(results.getByRole("row").filter({ hasText: "preact@11.0.0" })).toContainText(
    "Inconclusive",
  );
  await expect(
    results.getByRole("row").filter({ hasText: "@convex-dev/agent@0.7.3" }),
  ).toContainText("8 unconfirmed");
  expect(data.citation).toHaveLength(5);
  await expect(
    page.getByRole("heading", {
      name: "Does Zod load in Bun and Deno when the overall result is inconclusive?",
    }),
  ).toBeVisible();
  await expect(page.locator('a[href="/npm/zod/4.6.7"]')).toBeVisible();
  for (const report of data.citation) {
    await expect(
      page.locator(`article a[href="${new URL(report).pathname}"]`).first(),
    ).toBeVisible();
  }
  const origin = new URL(url).origin;
  const sitemap = await (await request.get("/sitemaps/pages.xml")).text();
  expect(sitemap).toContain(`<loc>${url}</loc><lastmod>${data.dateModified}</lastmod>`);
  expect(sitemap).toContain(`<loc>${origin}${migrationPath}</loc><lastmod>2026-11-13</lastmod>`);
  expect(sitemap).toContain(`<loc>${origin}/methodology</loc></url>`);
  expect(await (await request.get("/index.md")).text()).toContain(url);
  await page.getByRole("article").getByRole("link", { name: "Articles", exact: true }).click();
  await expect(page).toHaveURL(`${origin}/articles`);
  await expect(page.locator(`main a[href="${articlePath}"]`)).toBeVisible();
  expect(await (await fixture(request, "counts")).json()).toEqual(before);
});

test("article content and evidence links are present without JavaScript", async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Browser test base URL is required.");
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  try {
    const page = await context.newPage();
    const response = await page.goto(articlePath);
    expect(response?.ok()).toBe(true);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "npm dependency checklist for Bun and Deno", exact: true }),
    ).toHaveAttribute("href", migrationPath);
    await expect(page.getByRole("table")).toHaveCount(2);
    await expect(page.getByRole("link", { name: "Zod 4.6.7", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "zod/v4/core", exact: true })).toHaveAttribute(
      "href",
      "/reports/98dbec06-fdb3-4718-b60f-43f42171ad6c?cell=bun_1_4_2-subpaths-esm&entry=7#selected-result",
    );
    await page.goto(mcpArticlePath);
    await expect(
      page.getByRole("link", { name: "npm dependency checklist for Bun and Deno", exact: true }),
    ).toHaveAttribute("href", migrationPath);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Check npm compatibility with MCP: a guide for AI agents",
    );
    await expect(page.getByRole("heading", { name: "Claude Code", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Cursor", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Codex", exact: true })).toBeVisible();
    await expect(page.locator("pre").filter({ hasText: "claude mcp add" })).toContainText(
      "https://compatlab.me/mcp",
    );
    await expect(page.getByRole("table")).toHaveCount(2);
    await expect(page.getByRole("link", { name: "express@5.2.1", exact: true })).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Postgres CommonJS return types" })
        .getByRole("row")
        .filter({ hasText: "Bun 1.4.2" })
        .getByRole("cell", { name: "object", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("article")).toContainText("We made no database connection.");
  } finally {
    await context.close();
  }
});

test("article navigation and result tables fit phone and desktop layouts", async ({ page }) => {
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/articles", mcpArticlePath, articlePath]) {
      await page.goto(path);
      await expectResponsiveLayout(page);
      if (path === mcpArticlePath) {
        const instructions = page
          .getByRole("region", { name: "Reusable agent instructions" })
          .locator("pre");
        await instructions.focus();
        await expect(instructions).toBeFocused();
      }
      expect(
        (
          await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
            .analyze()
        ).violations,
      ).toEqual([]);
    }
    await page
      .getByRole("navigation", { name: "On this page" })
      .getByRole("link", { name: "The results", exact: true })
      .click();
    await expect(page).toHaveURL(/#results$/);
    const region = page.getByRole("region", { name: "Package loading results", exact: true });
    await region.focus();
    await expect(region).toBeFocused();
  }
});

test("troubleshooting guides connect the home page, evidence, and local checker", async ({
  page,
  request,
}) => {
  const sitemap = await (await request.get("/sitemaps/pages.xml")).text();
  await page.goto("/");
  const links = await page
    .locator('[aria-labelledby="guides-title"] a')
    .evaluateAll((items) => items.map((item) => item.getAttribute("href")));
  expect(links).toHaveLength(9);
  for (const path of links) {
    if (!path) throw new Error("Missing guide link");
    expect(sitemap).toContain(`${path}</loc>`);
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", page.url());
    await expect(page.locator("article pre")).toBeVisible();
    const evidence = page.locator(
      'article a[href^="/reports/"], article a[href*="/docs/studies/"]',
    );
    await expect(evidence).toHaveCount(1);
    const article = JSON.parse(
      (await page.locator('article script[type="application/ld+json"]').first().textContent()) ??
        "{}",
    );
    const link = await evidence.getAttribute("href");
    expect(article.citation[0]).toBe(new URL(link ?? "", page.url()).href);
    if (link?.startsWith("https:")) {
      expect(link).toMatch(/\/blob\/[0-9a-f]{40}\/docs\/studies\//);
      await expect(page.locator('article a[href^="/npm/"]')).toHaveCount(0);
    }
    await expect(page.locator('article a[href="/scan"]')).toHaveCount(1);
    await page.setViewportSize({ width: 375, height: 900 });
    await expectResponsiveLayout(page);
  }
  expect((await request.get("/articles/not-a-guide")).status()).toBe(404);
});

test("offers the public example and a local check in each article", async ({ request }) => {
  for (const path of [
    articlePath,
    mcpArticlePath,
    migrationPath,
    studyPath,
    "/articles/npm-behavior-study-2026-11",
    "/articles/sharp-could-not-load-linux",
  ]) {
    const html = await (await request.get(path)).text();
    const example = html.match(/<aside class="article-example".*?<\/aside>/s)?.[0];
    expect(example, path).toContain('href="/scan#example"');
    expect(example, path).toContain('href="/scan"');
    expect(example, path).toContain("typescript@^5.0.0");
  }
});
