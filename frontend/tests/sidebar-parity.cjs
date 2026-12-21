/**
 * Run with Playwright on NODE_PATH and TAXMATE_URL and TAXMATE_STATE set to
 * a site origin and private storageState for a user with Desk and SPA access.
 * Compares new forms, never saves them. Pass optional DocType names as arguments.
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { TAXMATE_URL, TAXMATE_STATE } = process.env;

async function compare() {
  assert.ok(TAXMATE_URL && TAXMATE_STATE);
  const origin = new URL(TAXMATE_URL).origin;
  const source = readFileSync(
    resolve(__dirname, "../../taxmate/api/spa_routes.py"),
    "utf8"
  );
  const routes = [
    ...source.matchAll(/^\s*"([^"]+)": "(\/[^"]+)\/\{name\}(?:\/edit)?",/gm),
  ];
  const requested = process.argv.slice(2);
  const cases = routes.filter(
    ([, dt]) => !requested.length || requested.includes(dt)
  );
  assert.ok(
    cases.length && (!requested.length || cases.length === requested.length)
  );
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    const ctx = await browser.newContext({
      baseURL: origin,
      storageState: TAXMATE_STATE,
      serviceWorkers: "block",
    });
    await ctx.route("**/*", (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      if (
        ["GET", "HEAD"].includes(req.method()) ||
        /\.(getdoctype|getdoc|get_list|get_value|search_link)$/.test(
          url.pathname
        )
      ) {
        return route.continue();
      }
      return route.fulfill({ json: { message: null } });
    });
    const desk = await ctx.newPage();
    const spa = await ctx.newPage();
    await desk.goto("/desk");
    await desk.waitForFunction(() => !!window.frappe?.set_route);
    for (const [, dt, path] of cases) {
      await desk.evaluate(
        (type) =>
          window.frappe.set_route(
            "Form",
            type,
            "new-" + type.toLowerCase().replaceAll(" ", "-") + "-qa"
          ),
        dt
      );
      await desk.waitForFunction(
        (type) => window.cur_frm?.doctype === type && window.cur_frm.is_new(),
        dt
      );
      await spa.goto("/taxmate" + path + "/new");
      await spa.locator(".std-form-layout").first().waitFor();
      await spa.waitForLoadState("networkidle");
      const expected = await desk
        .locator(".form-tabs-list:visible .nav-link:visible")
        .allTextContents();
      const tabs = spa.getByRole("tab");
      assert.deepEqual(
        await tabs.allTextContents(),
        expected.map((s) => s.trim()),
        dt
      );
      for (const tab of await tabs.all()) {
        await tab.click();
        assert.equal(await tab.getAttribute("aria-selected"), "true", dt);
      }
      assert.equal(await spa.locator(".page [role=alert]").count(), 0, dt);
      console.log("PASS", dt);
    }
  } finally {
    await browser.close();
  }
}

compare().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
