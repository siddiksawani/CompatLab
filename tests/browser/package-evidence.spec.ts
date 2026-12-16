import { AxeBuilder } from "@axe-core/playwright";
import { type APIRequestContext, expect, test } from "@playwright/test";
import {
  expectBelowSectionNavigation,
  expectResponsiveLayout,
  finish,
  fixture,
  requestScan,
} from "./helpers.js";

async function packageSitemaps(request: APIRequestContext) {
  const pages: string[] = [];
  for (const prefix of "0123456789abcdef") {
    const response = await request.get(`/sitemaps/npm-${prefix}.xml`);
    expect(response.status()).toBe(200);
    pages.push(await response.text());
  }
  return pages;
}

test.beforeEach(async ({ request }) => {
  await fixture(request, "reset");
});

test("explains successful planned checks with omitted exports without JavaScript", async ({
  page,
  request,
  browser,
}) => {
  await requestScan(page, "compatlab-browser-fixture");
  await finish(page, request, "execute-omitted");
  const reportPath = new URL(page.url()).pathname;
  const before = await (await fixture(request, "counts")).json();
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const reader = await context.newPage();
    await reader.goto(new URL("/npm/compatlab-browser-fixture/1.0.0", page.url()).href);
    await expect(reader.locator(".lede")).toContainText(
      "All applicable planned checks completed, but some public exports were not included",
    );
    await expect(reader.locator(".lede")).toContainText(
      "compatlab-browser-fixture@1.0.0 passed the recorded loading checks",
    );
    await expect(reader.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /passed the recorded loading checks.*Coverage is limited/,
    );
    await expect(
      reader.getByRole("heading", { name: "Exports outside these checks" }),
    ).toBeVisible();
    await expect(reader.getByText("./locales/*", { exact: true })).toBeVisible();
    await expect(reader.getByText("This is untested coverage", { exact: false })).toBeVisible();
    await expect(
      reader.getByRole("link", { name: "See all recorded planner omissions" }),
    ).toHaveAttribute("href", `${reportPath}#planner-omissions`);
    await reader.getByRole("link", { name: "See all recorded planner omissions" }).click();
    await expect(reader).toHaveURL(new RegExp(`${reportPath}#planner-omissions$`));
    await expectBelowSectionNavigation(reader, reader.locator("#planner-omissions summary"));
    const markdown = await request.get(reportPath, { headers: { accept: "text/markdown" } });
    expect(markdown.headers()["content-type"]).toContain("text/markdown");
    const explanation = await markdown.text();
    expect(explanation).toContain(
      "All applicable planned checks completed, but some public exports",
    );
    expect(explanation).toContain("Wildcard export pattern; matching imports were not enumerated");
    expect(explanation).toContain("Untested exports are not evidence of failed imports");
    expect(await (await fixture(request, "counts")).json()).toEqual(before);
  } finally {
    await context.close();
  }
});

test("distinguishes missing evidence, another tested version and an active scan", async ({
  page,
  request,
}) => {
  const name = "@compatlab/browser-fixture";
  await page.goto(`/packages?${new URLSearchParams({ name, version: "1.0.0" })}`);
  await expect(
    page.getByRole("heading", { name: "No published report for 1.0.0 yet." }),
  ).toBeVisible();
  await expect(page.getByText("not that it failed", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Other tested versions" })).toHaveCount(0);
  expect(await (await fixture(request, "counts")).json()).toEqual({ scans: 0, jobs: 0 });
  await page.getByRole("button", { name: "Request a scan", exact: true }).click();
  await expect(page).toHaveURL(/\/scans\//);
  await page.goto(`/packages?${new URLSearchParams({ name, version: "1.0.0" })}`);
  await expect(
    page.getByRole("heading", { name: "A scan is in progress for 1.0.0." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Request a scan", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "View scan progress" }).click();
  await finish(page, request);
  const reportPath = new URL(page.url()).pathname;
  const before = await (await fixture(request, "counts")).json();
  await page.goto(`/packages?${new URLSearchParams({ name, version: "2.0.0" })}`);
  await expect(
    page.getByRole("heading", { name: "No published report for 2.0.0 yet." }),
  ).toBeVisible();
  const alternatives = page.getByRole("region", { name: "Other tested versions" });
  await expect(alternatives).toContainText("These results do not describe 2.0.0.");
  await expect(alternatives).toContainText("Node.js 24.21.0");
  await expect(alternatives).toContainText("Bun 1.4.2");
  await expect(alternatives.getByRole("link")).toHaveAttribute("href", reportPath);
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expectResponsiveLayout(page);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await alternatives.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("1.0.0");
  expect(await (await fixture(request, "counts")).json()).toEqual(before);
  await fixture(request, "invalidate");
  await page.goto(`/packages?${new URLSearchParams({ name, version: "2.0.0" })}`);
  await expect(page.getByRole("heading", { name: "Other tested versions" })).toHaveCount(0);
});

for (const name of ["compatlab-browser-fixture", "@compatlab/browser-fixture"]) {
  test(`serves indexable ${name} version evidence with immutable report links`, async ({
    page,
    request,
  }, info) => {
    await requestScan(page, name);
    await finish(page, request, "execute-optional-peers");
    const reportUrl = page.url();
    const reportId = new URL(reportUrl).pathname.split("/").at(-1);
    const counts = await (await fixture(request, "counts")).json();
    const overviewPath = `/npm/${name}`;
    const path = `${overviewPath}/1.0.0`;
    const overview = await request.get(overviewPath);
    expect(overview.status()).toBe(200);
    const overviewHtml = await overview.text();
    expect(overviewHtml).toContain(
      `rel="canonical" href="${new URL(overviewPath, reportUrl).href}"`,
    );
    expect(overviewHtml).toContain("Tested versions");
    expect(overviewHtml).toContain(`href="${path}"`);
    await page.getByRole("link", { name: "Version summary", exact: true }).click();
    await expect(page).toHaveURL(new URL(path, reportUrl).href);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", page.url());
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
    await expect(page.getByRole("link", { name: "Full report and provenance" })).toHaveAttribute(
      "href",
      new URL(reportUrl).pathname,
    );
    await expect(page.locator(".lede")).toContainText("inconclusive");
    await expect(page).toHaveTitle(
      `${name}@1.0.0 loading tests on Node.js, Bun and Deno | CompatLab`,
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${name} 1.0.0`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /Loading results.*inconclusive/,
    );
    await expect(
      page.getByRole("heading", { name: `Does ${name} work with Bun?`, exact: true }),
    ).toBeVisible();
    const breadcrumbs = JSON.parse(
      await page.locator('script[type="application/ld+json"]').innerText(),
    );
    expect(breadcrumbs["@type"]).toBe("BreadcrumbList");
    expect(breadcrumbs.itemListElement.at(-1).item).toBe(page.url());
    await expect(page.getByRole("heading", { name: "Missing optional peers" })).toBeVisible();
    await expect(page.locator(".notice")).toContainText("@fixture/renderer");
    const badgePath = `/api/v1/badges/${reportId}/shields`;
    const badgeEndpoint = `${badgePath}?mode=import`;
    await page.getByText("Root import badge", { exact: true }).click();
    const snippet = await page.locator("details[open] pre").textContent();
    const shieldUrl = snippet?.match(/\]\((https:\/\/img\.shields\.io\/[^)]+)\)/)?.[1];
    expect(shieldUrl).toBeDefined();
    expect(new URL(shieldUrl ?? "").searchParams.get("url")).toBe(
      new URL(badgeEndpoint, reportUrl).href,
    );
    expect(snippet).toContain(`](${reportUrl})`);
    const badge = await request.get(badgeEndpoint);
    expect(badge.status()).toBe(200);
    expect(badge.headers()["cache-control"]).toBe("no-store");
    expect(await badge.json()).toMatchObject({ schemaVersion: 1, label: "root import" });
    expect((await request.get(`${badgePath}?mode=latest`)).status()).toBe(400);
    expect((await request.get(`${badgePath}?group=0`)).status()).toBe(400);
    expect((await request.get(`${badgePath}?group=2`)).status()).toBe(404);
    expect((await request.get("/api/v1/badges/no-report/shields")).status()).toBe(400);
    expect(
      await (
        await request.get("/api/v1/badges/00000000-0000-4000-8000-000000000001/shields")
      ).json(),
    ).toMatchObject({ message: "report unavailable", color: "lightgrey" });
    await page.getByText("Root import badge", { exact: true }).click();
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expectResponsiveLayout(page);
      await page.screenshot({ path: info.outputPath(`package-${width}.png`), fullPage: true });
    }
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    const html = await request.get(path);
    expect(html.status()).toBe(200);
    expect(await html.text()).toContain("Missing optional peers");
    await page.goto("/npm/compatibility");
    await expect(page.getByRole("link", { name: `${name}@1.0.0`, exact: true })).toHaveAttribute(
      "href",
      path,
    );
    await page.goto("/npm/compatibility/failures");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
    await expect(
      page.getByText(
        "No eligible reports currently contain a qualifying loading failure for this selection.",
        {
          exact: false,
        },
      ),
    ).toBeVisible();
    const summary = await request.get(`/api/v1/reports/${reportId}/summary`);
    expect(summary.status()).toBe(200);
    expect(await summary.json()).toMatchObject({
      reportPath: new URL(reportUrl).pathname,
      summary: {
        artifact: { name, version: "1.0.0" },
        missingOptionalPeers: [{ name: "@fixture/renderer", range: "^2.0.0" }],
      },
    });
    const sitemaps = await packageSitemaps(request);
    expect(await (await request.get("/sitemaps/pages.xml")).text()).not.toContain(
      "/npm/compatibility/failures",
    );
    expect(sitemaps.join("").split(`${overviewPath}</loc>`).length - 1).toBe(1);
    expect(sitemaps.join("").split(path).length - 1).toBe(1);
    const agentGuide = await request.get("/llms.txt");
    expect(agentGuide.headers()["content-type"]).toContain("text/markdown");
    expect(agentGuide.headers()["content-signal"]).toBe("search=yes, ai-input=yes, ai-train=no");
    expect(await agentGuide.text()).toContain("status.current");
    const reportMarkdown = await request.get(new URL(reportUrl).pathname, {
      headers: { accept: "text/markdown" },
    });
    expect(reportMarkdown.headers()["content-type"]).toContain("text/markdown");
    const reportText = await reportMarkdown.text();
    expect(reportText).toContain("work with Bun");
    expect(reportText).toContain("### Next test after a loading pass");
    expect(html.headers().link).toContain('rel="describedby"');
    expect((await request.post("/llms.txt")).status()).toBe(405);
    expect(
      (await (await request.get("/openapi.json")).json()).paths["/api/v1/reports/{id}/summary"].get
        .operationId,
    ).toBe("getReportSummary");
    await fixture(request, "invalidate");
    expect(await (await request.get(badgeEndpoint)).json()).toMatchObject({
      message: "report withdrawn",
      color: "lightgrey",
    });
    const missing = await page.goto(path);
    expect(missing?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "No published evidence at this address" }),
    ).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const withdrawn = await packageSitemaps(request);
    expect(withdrawn.join("")).not.toContain(path);
    expect(withdrawn.join("")).not.toContain(`${overviewPath}</loc>`);
    expect((await request.get(overviewPath)).status()).toBe(404);
    await page.goto("/npm/compatibility");
    await expect(page.getByRole("link", { name: `${name}@1.0.0`, exact: true })).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
    expect(await (await request.get("/sitemaps/pages.xml")).text()).not.toContain(
      "/npm/compatibility",
    );
    expect(await (await request.get(`/api/v1/reports/${reportId}/summary`)).json()).toMatchObject({
      status: { current: false },
    });
    expect(await (await fixture(request, "counts")).json()).toEqual(counts);
  });
}

test("distinguishes earlier environments and returns 404 for missing or malformed identities", async ({
  page,
  request,
}) => {
  const { scanId } = await (await fixture(request, "earlier-environment")).json();
  await page.goto(`/scans/${scanId}`);
  await finish(page, request);
  await page.getByRole("link", { name: "Version summary", exact: true }).click();
  await expect(page.getByText("Earlier execution environment", { exact: true })).toBeVisible();
  const counts = await (await fixture(request, "counts")).json();
  for (const path of [
    "/npm/compatlab-browser-fixture/latest",
    "/npm/compatlab-browser-fixture/2.0.0",
    "/npm/missing-fixture/1.0.0",
    "/npm/@compatlab/1.0.0",
    "/npm/compatlab-browser-fixture/1.0.0/extra",
    "/npm/compatlab-browser-fixture/%2E%2E%2Fbad",
    "/npm/%40compatlab%2Fbrowser-fixture/1.0.0",
  ]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
  expect(await (await fixture(request, "counts")).json()).toEqual(counts);
});
