import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectResponsiveLayout, finish, fixture, requestScan } from "./helpers.js";

test("matches locally and links the exact report without uploading names or creating scans", async ({
  page,
  request,
}) => {
  await fixture(request, "reset");
  await requestScan(page, "compatlab-browser-fixture");
  await finish(page, request, "execute-mixed");
  const path = new URL(page.url()).pathname;
  const before = await (await fixture(request, "counts")).json();
  await page.goto("/");
  await page.getByRole("link", { name: "Check a package.json or lockfile" }).click();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", page.url());
  const html = await (await request.get("/scan")).text();
  expect(html).toContain('href="/npm/compatlab-browser-fixture/1.0.0"');
  expect(await (await request.get("/sitemaps/pages.xml")).text()).toContain("/scan</loc>");
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(page.getByText("Needs an exact version")).toBeVisible();
  const seen: string[] = [];
  page.on("request", (r) => seen.push(r.url() + (r.postData() ?? "")));
  const input = page.locator("#project-file");
  await input.setInputFiles({
    name: "package.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        dependencies: { "compatlab-browser-fixture": "1.0.0" },
        devDependencies: { "@local/private-canary": "1.2.3" },
      }),
    ),
  });
  await expect(page.getByText("@local/private-canary 1.2.3")).toBeVisible();
  await expect(page.locator(".scan-list a")).toHaveAttribute("href", path);
  await expect(page.getByText(/^Full report ·/)).toBeVisible();
  await page.getByLabel("Include dev dependencies").uncheck();
  await expect(page.getByText("1 exact match · 0 unmatched")).toBeVisible();
  await page.getByRole("combobox", { name: "Root loading method" }).selectOption("commonjs");
  await page.getByRole("combobox", { name: "Runtime", exact: true }).selectOption({ index: 1 });
  await expect(page.locator(".scan-list .result")).toHaveCount(1);
  await page.setViewportSize({ width: 375, height: 900 });
  await expectResponsiveLayout(page);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await input.setInputFiles({
    name: "package-lock.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        lockfileVersion: 3,
        packages: { "node_modules/compatlab-browser-fixture": { version: "9.8.7" } },
      }),
    ),
  });
  await expect(page.getByText("0 exact matches · 1 unmatched")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View separate report for compatlab-browser-fixture@1.0.0" }),
  ).toHaveAttribute("href", path);
  await expect(page.locator(".scan-list .result")).toHaveCount(0);
  await expectResponsiveLayout(page);
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.locator(".scan-list")).toHaveCount(0);
  expect(seen.join(" ")).not.toContain("private-canary");
  expect(await (await fixture(request, "counts")).json()).toEqual(before);
});
