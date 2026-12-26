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
  const endpoint = "/api/v1/project-catalog";
  const index = await request.get(endpoint, { headers: { "accept-encoding": "gzip" } });
  expect(index.status()).toBe(200);
  expect(index.headers()["content-encoding"]).toBe("gzip");
  const etag = index.headers().etag;
  if (!etag) throw new Error("Missing catalog revision");
  expect(await index.json()).toMatchObject({
    schemaVersion: 1,
    limited: false,
    reports: [{ name: "compatlab-browser-fixture", version: "1.0.0" }],
  });
  expect((await request.get(endpoint, { headers: { "if-none-match": etag } })).status()).toBe(304);
  expect((await request.get(`${endpoint}?name=unused`)).status()).toBe(400);
  const html = await (await request.get("/scan")).text();
  expect(html).toContain('href="/npm/compatlab-browser-fixture/1.0.0"');
  expect(await (await request.get("/sitemaps/pages.xml")).text()).toContain("/scan</loc>");
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(page.getByText("Needs an exact version")).toBeVisible();
  const invitation = page.getByText("Did this check help you decide what to test next?");
  await expect(invitation).toHaveCount(0);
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
  await invitation.click();
  const feedback = page.getByRole("link", { name: "Share feedback on GitHub" });
  await expect(feedback).toHaveAttribute(
    "href",
    "https://github.com/siddiksawani/CompatLab/issues/58",
  );
  await expect(feedback).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.getByText(/Comments are public/)).toBeVisible();
  await invitation.click();
  await expect(page.locator(".scan-list a")).toHaveAttribute("href", path);
  await expect(page.getByText(/^Full report ·/)).toBeVisible();
  await input.setInputFiles({
    name: "pnpm-lock.yaml",
    mimeType: "application/yaml",
    buffer: Buffer.from(`lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      compatlab-browser-fixture: {version: 1.0.0}
    devDependencies:
      private-pnpm-canary: {version: 2.0.0}
packages:
  compatlab-browser-fixture@1.0.0: {}
  private-pnpm-canary@2.0.0: {}
snapshots:
  compatlab-browser-fixture@1.0.0: {}
  private-pnpm-canary@2.0.0: {}`),
  });
  await expect(page.getByText("private-pnpm-canary 2.0.0")).toBeVisible();
  expect(seen.join("")).not.toContain("private-pnpm-canary");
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
  for (const [name, text] of [
    [
      "bun.lock",
      '{"lockfileVersion":1,"workspaces":{},"packages":{"compatlab-browser-fixture":["compatlab-browser-fixture@1.0.0","",{}],}}',
    ],
    [
      "yarn.lock",
      '__metadata:\n  version: 8\n"compatlab-browser-fixture@npm:^1":\n  version: 1.0.0\n  resolution: "compatlab-browser-fixture@npm:1.0.0"',
    ],
  ] as const) {
    await input.setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
    await expect(page.getByText(/Showing the whole/)).toContainText(
      name === "bun.lock" ? "Bun" : "Yarn",
    );
    await expect(page.getByLabel("Include dev dependencies")).toBeDisabled();
    await expect(page.locator(".scan-list a")).toHaveAttribute("href", path);
  }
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
  await expect(invitation).toBeVisible();
  expect(seen.some((url) => url.startsWith("https://github.com/"))).toBe(false);
  await expect(
    page.getByRole("link", { name: "View separate report for compatlab-browser-fixture@1.0.0" }),
  ).toHaveAttribute("href", path);
  await expect(page.locator(".scan-list .result")).toHaveCount(0);
  await expectResponsiveLayout(page);
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.locator(".scan-list")).toHaveCount(0);
  await expect(invitation).toHaveCount(0);
  expect(seen.join(" ")).not.toContain("private-canary");
  expect(await (await fixture(request, "counts")).json()).toEqual(before);
});

test("matches installed dependencies and links the package that loaded them", async ({
  page,
  request,
}) => {
  await fixture(request, "reset");
  await requestScan(page, "compatlab-browser-fixture");
  await finish(page, request, "execute-dependencies");
  const report = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { name: "Installed dependencies" })).toBeVisible();
  await expect(page.locator("#dependencies")).toContainText("1 loaded in every attempted runtime");
  await page.getByText("fixture-broken@3.0.0").click();
  await expect(page.locator("#dependencies .result.fail")).toHaveCount(2);
  await expectResponsiveLayout(page);
  await page.goto("/scan");
  await expect(page.getByText("Browse the 1 versions with a full report")).toBeVisible();
  await page.locator("#project-file").setInputFiles({
    name: "package-lock.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          "node_modules/@fixture/healthy": { version: "2.0.0" },
          "node_modules/compatlab-browser-fixture": { version: "1.0.0" },
          "node_modules/fixture-broken": { version: "3.0.0" },
          "node_modules/fixture-unknown": { version: "1.0.0" },
        },
      }),
    ),
  });
  await expect(page.getByText("3 exact matches · 1 unmatched")).toBeVisible();
  await expect(page.getByText("2 matches were loaded as an installed dependency")).toBeVisible();
  const links = page.locator(".scan-list li > div:first-child > a");
  await expect(links.first()).toHaveText("fixture-broken@3.0.0");
  await expect(links.first()).toHaveAttribute("href", `${report}#dependencies`);
  await expect(
    page.getByText("Loaded as a dependency of compatlab-browser-fixture@1.0.0"),
  ).toHaveCount(2);
  await page.setViewportSize({ width: 375, height: 900 });
  await expectResponsiveLayout(page);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.locator("#project-file").setInputFiles({
    name: "package-lock.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          "": { dependencies: { "@fixture/healthy": "^2", unmatched: "1.0.0" } },
          "node_modules/fixture-broken": { version: "3.0.0" },
          "node_modules/@fixture/healthy": { version: "2.0.0" },
          "node_modules/unmatched": { version: "1.0.0" },
          "node_modules/other": { version: "1.0.0" },
        },
      }),
    ),
  });
  await expect(page.locator(".scan-direct")).toContainText("1 of 2 exact matches");
  await expect(links.first()).toHaveText("@fixture/healthy@2.0.0");
  await expect(page.locator(".scan-list .scan-direct-tag")).toHaveCount(2);
  const direct = page.getByLabel("Show only direct dependencies");
  await direct.check();
  await expect(page.locator(".scan-list li")).toHaveCount(2);
  await expect(page.getByText("2 exact matches · 2 unmatched")).toBeVisible();
  await expect(page.getByText("unmatched 1.0.0")).toBeVisible();
  await expectResponsiveLayout(page);
  await direct.uncheck();
  await expect(page.locator(".scan-list li")).toHaveCount(4);
  await links.first().click();
  await expect(page.locator("#dependencies")).toBeInViewport();
});

test("distinguishes example use, file attempts and successful comparisons without sending file details", async ({
  page,
  request,
}) => {
  await fixture(request, "reset");
  // A late report page view must never enter the scanner-only activity observer.
  const setup = await page.context().newPage();
  try {
    await requestScan(setup, "compatlab-browser-fixture");
    await finish(setup, request, "execute-mixed");
  } finally {
    await setup.close();
  }
  // Keep repeated attempts in one activity window until the explicit rollover below.
  await page.clock.setFixedTime(new Date("2026-12-01T12:09:59Z"));
  const actions: string[] = [];
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "doNotTrack", { value: "0", configurable: true });
    Object.defineProperty(navigator, "globalPrivacyControl", { value: false, configurable: true });
  });
  await page.route("**/api/v1/browser-activity", async (route) => {
    const signal = route.request().postDataJSON();
    expect(signal).toEqual({
      actions: expect.any(Array),
      page: "project",
      source: expect.any(String),
      research: true,
      automated: expect.any(Boolean),
    });
    expect(route.request().headers().referer).toBeUndefined();
    expect(route.request().headers().cookie).toBeUndefined();
    actions.push(...signal.actions);
    await route.fulfill({ status: 204 });
  });
  await page.goto("/scan?research=1");
  await expect.poll(() => actions).toEqual(["page_view"]);
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(page.getByText("Needs an exact version")).toBeVisible();
  await expect.poll(() => actions).toEqual(["page_view", "project_example"]);
  const choose = (contents: string) =>
    page.locator("#project-file").setInputFiles({
      name: "private-canary.json",
      mimeType: "application/json",
      buffer: Buffer.from(contents),
    });
  await choose("{");
  await expect(page.locator(".scan").getByRole("alert")).toContainText("JSON");
  const attempts = ["page_view", "project_example", "project_file_selected", "project_file_error"];
  await expect.poll(() => actions.slice().sort()).toEqual(attempts.slice().sort());
  actions.length = 0;
  const dependencies = { "compatlab-browser-fixture": "1.0.0" };
  const devDependencies = { "@local/private-canary": "1.2.3" };
  await choose(JSON.stringify({ dependencies, devDependencies }));
  await expect.poll(() => actions).toEqual(["project_partial"]);
  await page.getByLabel("Include dev dependencies").uncheck();
  await expect(page.getByText("1 exact match · 0 unmatched")).toBeVisible();
  await choose(JSON.stringify({ dependencies: { "compatlab-browser-fixture": "^1.0.0" } }));
  await expect(page.getByText("0 exact matches · 1 unmatched")).toBeVisible();
  await expect(page.getByText("Within your range")).toBeVisible();
  await expect(page.locator(".range-reference a")).toHaveText("compatlab-browser-fixture@1.0.0");
  await expect(page.locator(".range-reference")).toContainText("import");
  await expect(page.locator(".range-reference")).toContainText("require");
  await expect.poll(() => actions).toEqual(["project_partial", "project_none"]);
  await choose(JSON.stringify({ dependencies: devDependencies }));
  await expect(page.locator(".range-reference")).toHaveCount(0);
  await expect.poll(() => actions).toEqual(["project_partial", "project_none"]);
  await page.clock.setFixedTime(new Date("2026-12-01T12:10:00Z"));
  await choose(JSON.stringify({ dependencies }));
  await expect
    .poll(() => actions.slice().sort())
    .toEqual(["project_all", "project_file_selected", "project_none", "project_partial"]);
  const link = page.locator(".scan-list a");
  await link.evaluate((el) => el.addEventListener("click", (event) => event.preventDefault()));
  await link.click();
  await expect.poll(() => actions.at(-1)).toBe("project_report_opened");
});

test("opens a no-file example from a report and compares pasted JSON only on request", async ({
  page,
  request,
}) => {
  await fixture(request, "reset");
  await requestScan(page, "compatlab-browser-fixture");
  await finish(page, request, "execute-mixed");
  const before = await (await fixture(request, "counts")).json();
  const seen: string[] = [];
  const actions: string[] = [];
  page.on("request", (req) => {
    seen.push(req.url() + (req.postData() ?? ""));
    if (req.url().endsWith("/api/v1/browser-activity")) {
      const signal = req.postDataJSON();
      if (signal.page === "project") actions.push(...signal.actions);
    }
  });
  await page.getByRole("link", { name: "See example results" }).click();
  await expect(page).toHaveURL(/\/scan#example$/);
  await expect(page.getByRole("heading", { name: /^Example · 1 exact match/ })).toBeInViewport();
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Project checker" }),
  ).toHaveAttribute("aria-current", "page");
  await expect.poll(() => actions).toContain("project_example");
  await page.getByText("Paste file contents instead").click();
  const paste = page.getByRole("textbox", { name: /Manifest or lockfile contents/ });
  const compare = page.getByRole("button", { name: "Compare pasted file" });
  await paste.fill("{");
  await compare.click();
  await expect(page.locator(".scan").getByRole("alert")).toContainText("JSON");
  await expect.poll(() => actions).toContain("project_file_error");
  await paste.fill(
    JSON.stringify({
      dependencies: { "compatlab-browser-fixture": "1.0.0", "@private/pasted-canary": "^0.0.7" },
    }),
  );
  await expect(page.locator(".scan-list")).toHaveCount(0);
  expect(actions.filter((action) => action.startsWith("project_")).sort()).toEqual([
    "project_example",
    "project_file_error",
  ]);
  await compare.click();
  await expect(page.getByText("1 exact match · 1 unmatched")).toBeInViewport();
  await expect(page.getByText("@private/pasted-canary ^0.0.7")).toBeVisible();
  await expect.poll(() => actions).toContain("project_partial");
  expect(actions).not.toContain("project_file_selected");
  await expectResponsiveLayout(page);
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(paste).toHaveValue("");
  await expect(page.locator(".scan-list")).toHaveCount(0);
  expect(seen.join(" ")).not.toContain("pasted-canary");
  expect(await (await fixture(request, "counts")).json()).toEqual(before);
});

test("offers copyable npm commands without sending a project or starting a scan", async ({
  page,
  request,
}) => {
  await fixture(request, "reset");
  const before = await (await fixture(request, "counts")).json();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          document.documentElement.dataset.copied = value;
        },
      },
    });
  });
  for (const [path, command] of [
    ["/", "npx compatlab"],
    ["/scan", "npx compatlab"],
    ["/bun-compatibility-checker", "npx compatlab --runtime bun"],
    ["/deno-compatibility-checker", "npx compatlab --runtime deno"],
  ] as const) {
    const response = await page.goto(path);
    expect(await response?.text()).toContain(`<code>${command}</code>`);
    const panel = page.locator(".project-command");
    await expect(panel.getByRole("link", { name: "CLI on npm" })).toHaveAttribute(
      "href",
      "https://www.npmjs.com/package/compatlab",
    );
    await panel.getByRole("button", { name: "Copy command" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-copied", command);
    await expect(panel.getByRole("status")).toHaveText("Copied.");
    await expectResponsiveLayout(page);
  }
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.getByRole("button", { name: "Copy command" }).click();
  await expect(page.getByRole("textbox", { name: "Copy command" })).toHaveValue(
    "npx compatlab --runtime deno",
  );
  await expectResponsiveLayout(page);
  for (const path of ["/methodology", "/api", "/privacy", "/index.md", "/llms.txt"]) {
    const content = await request.get(path);
    expect(content.status()).toBe(200);
    expect(await content.text(), path).toContain("npx compatlab");
  }
  expect(await (await fixture(request, "counts")).json()).toEqual(before);
});

test("explains a missing root peer without borrowing evidence from subpaths or other runtimes", async ({
  page,
  request,
}) => {
  await fixture(request, "reset");
  await requestScan(page, "compatlab-browser-fixture");
  await finish(page, request, "execute-root-peer");
  const notice = page.getByRole("complementary", { name: "Optional peer requirements" });
  await expect(notice).toContainText("@fixture/renderer · declared range ^2.0.0");
  await notice.getByRole("link", { name: /Node.js 24.*import compatlab-browser-fixture$/ }).click();
  await expect(page.locator("#selected-result")).toContainText(
    "Requires optional peer: @fixture/renderer",
  );
  const path = "/api/v1/project-catalog";
  const old = await request.get(path);
  expect(await old.json()).not.toHaveProperty("peers");
  const context = await request.get(path, {
    headers: { "X-CompatLab-Peer-Context": "1", "If-None-Match": old.headers().etag ?? "" },
  });
  expect(context.status()).toBe(200);
  expect(context.headers().vary?.toLowerCase()).toContain("x-compatlab-peer-context");
  expect((await context.json()).peers).toEqual([
    [0, 0, "@fixture/renderer", "^2.0.0"],
    [0, 2, "@fixture/renderer", "^2.0.0"],
  ]);
  await page.goto("/scan");
  const input = page.locator("#project-file");
  const choose = async (listed: boolean) =>
    input.setInputFiles({
      name: "package.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          dependencies: {
            "compatlab-browser-fixture": "1.0.0",
            ...(listed ? { "@fixture/renderer": "^2" } : {}),
          },
        }),
      ),
    });
  await choose(false);
  const note = page.locator(".scan-peer");
  await expect(note).toContainText("try the declared range");
  await choose(true);
  await expect(note).toContainText("Your file lists it");
  const runtime = page.getByRole("combobox", { name: "Runtime", exact: true });
  await runtime.selectOption("Bun");
  await expect(note).toContainText(
    "Node.js 24.21.0, Node.js 26.10.0 reported a missing optional peer during import",
  );
  await expect(note).toContainText("separate failed load is unconfirmed");
  await expectResponsiveLayout(page);
  await runtime.selectOption("Deno");
  await expect(note).toHaveCount(0);
  await runtime.selectOption("All runtimes");
  await page.getByRole("combobox", { name: "Root loading method" }).selectOption("commonjs");
  await expect(note).toHaveCount(0);
});
