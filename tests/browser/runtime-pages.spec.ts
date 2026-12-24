import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectResponsiveLayout, finish, fixture, requestScan } from "./helpers.js";

const paths = [
  "/bun-compatibility-checker",
  "/deno-compatibility-checker",
  "/node-to-bun-migration",
  "/node-to-deno-migration",
  "/npm-native-addons",
];

test("runtime pages have distinct crawlable content and canonical links", async ({
  page,
  request,
}) => {
  const sitemap = await (await request.get("/sitemaps/pages.xml")).text();
  const home = await (await request.get("/")).text();
  const scan = await (await request.get("/scan")).text();
  const titles = new Set<string>();
  for (const path of paths) {
    expect(sitemap).toContain(`${path}</loc>`);
    for (const html of [home, scan]) expect(html).toContain(`href="${path}"`);
    const html = await (await request.get(path)).text();
    expect(html).toContain("<h1>");
    expect(html).toMatch(/href="\/(?:reports|(?:bun|deno)-compatibility-checker)/);
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", page.url());
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
    titles.add(await page.title());
    await page.setViewportSize({ width: 375, height: 900 });
    await expectResponsiveLayout(page);
  }
  expect(titles.size).toBe(paths.length);
});

test("migration examples preselect a runtime, keep the file local and allow changing the filter", async ({
  page,
  request,
}) => {
  await fixture(request, "reset");
  await requestScan(page, "compatlab-browser-fixture");
  await finish(page, request, "execute-mixed");
  const before = await (await fixture(request, "counts")).json();
  for (const runtime of ["Bun", "Deno"]) {
    const slug = runtime.toLowerCase();
    await page.goto(`/node-to-${slug}-migration`);
    await page.getByRole("link", { name: "Try a public example" }).click();
    await expect(page).toHaveURL(new RegExp(`/${slug}-compatibility-checker#example$`));
    const filter = page.getByRole("combobox", { name: "Runtime", exact: true });
    await expect(filter).toHaveValue(runtime);
    await expect(page.locator(".scan-list .result")).toHaveCount(1);
    await expect(page.locator(".scan-list").filter({ has: page.locator(".result") })).toContainText(
      `${runtime} `,
    );
    await expect(
      page.locator(".scan-list").filter({ has: page.locator(".result") }),
    ).not.toContainText("Node.js ");
    const requests: string[] = [];
    page.on("request", (req) => requests.push(req.url() + (req.postData() ?? "")));
    await page.locator("#project-file").setInputFiles({
      name: "package.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          dependencies: { "compatlab-browser-fixture": "^1.0.0", "private-only-fixture": "1.0.0" },
        }),
      ),
    });
    await expect(page.locator(".range-reference")).toContainText(`${runtime} `);
    await expect(page.locator(".range-reference")).not.toContainText("Node.js ");
    await filter.selectOption("All runtimes");
    await expect(page.locator(".range-reference")).toContainText("Node.js ");
    expect(requests.join("")).not.toContain("private-only-fixture");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  expect(await (await fixture(request, "counts")).json()).toEqual(before);
});
