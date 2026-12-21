/**
 * Read-only comparison against an installed Desk using Playwright Chromium.
 * Run with Playwright on NODE_PATH, TAXMATE_URL (site origin), TAXMATE_STATE
 * (private Playwright storageState for a user with Desk and SPA access),
 * and TAXMATE_CUSTOMER (a saved Customer in the user's active company).
 */
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { TAXMATE_URL, TAXMATE_STATE, TAXMATE_CUSTOMER } = process.env;

async function collect(page, desk, fresh) {
  const id = fresh
    ? desk
      ? "new-customer-1"
      : "new"
    : encodeURIComponent(TAXMATE_CUSTOMER);
  await page.goto((desk ? "/desk/customer/" : "/taxmate/customers/") + id);
  const tabs = desk
    ? page.locator(".form-tabs-list:visible .nav-link:visible")
    : page.getByRole("tab");
  const count = fresh ? 7 : 11;
  await tabs.nth(count - 1).waitFor();
  assert.equal(await tabs.count(), count);
  if (!desk) {
    const original = page.viewportSize();
    for (const width of [360, 390, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => document.fonts.ready);
      if (fresh && width === 390) {
        await tabs
          .first()
          .evaluate((el) => el.scrollIntoView({ block: "start" }));
        const settings = tabs.nth(3);
        await settings.dblclick();
        assert.equal(await settings.getAttribute("aria-selected"), "true");
        await tabs.first().click();
      }
      assert.ok(
        await page.locator(".tm-form-tabs").evaluate((el) => {
          const bounds = el.getBoundingClientRect();
          return (
            el.scrollWidth <= el.clientWidth + 1 &&
            [...el.querySelectorAll("button")].every((b) => {
              const r = b.getBoundingClientRect();
              return (
                r.left >= Math.max(0, bounds.left) - 1 &&
                r.right <= Math.min(innerWidth, bounds.right) + 1 &&
                r.height >= 44
              );
            })
          );
        }),
        `Tab overflow or clipped target at ${width}px`
      );
    }
    await page.setViewportSize(original);
  }
  const result = [];
  for (let index = 0; index < count; index++) {
    const tab = tabs.nth(index);
    await tab.click();
    if (desk) {
      await page.locator(".tab-pane.active:visible").first().waitFor();
      await page.evaluate(() => window.frappe.after_ajax());
    } else {
      await page.locator('[role="tab"][aria-selected=true]').first().waitFor();
    }
    const fields = async () => {
      if (desk) {
        return page
          .locator(".frappe-control[data-fieldname]:visible")
          .evaluateAll((elements) =>
            elements.flatMap((el) => {
              const df = window.cur_frm.fields_dict[el.dataset.fieldname]?.df;
              if (
                !df ||
                [
                  "Table",
                  "Table MultiSelect",
                  "Button",
                  "HTML",
                  "Image",
                ].includes(df.fieldtype) ||
                el.closest(".grid-row")
              )
                return [];
              return [[df.fieldname, !!Number(df.reqd), df.fieldtype]];
            })
          );
      }
      return page
        .locator(".tm-control[data-fieldname]:visible")
        .evaluateAll((elements) =>
          elements
            .filter((el) => !el.closest("table"))
            .map((el) => [
              el.dataset.fieldname,
              el.classList.contains("reqd"),
              el.dataset.fieldtype,
            ])
        );
    };
    const collapsed = await fields();
    const closed = page.locator(
      desk
        ? ".section-head.collapsed:visible"
        : "details.customer-section:not([open]) summary"
    );
    for (const section of await closed.all()) {
      await section.click();
      if (desk)
        await page.evaluate(() => window.jQuery(".section-body").finish());
    }
    const sort = (rows) => rows.sort(([a], [b]) => a.localeCompare(b));
    const heading = (await tab.textContent()).trim().toLowerCase();
    const grid = await page
      .locator(desk ? ".form-grid:visible" : ".tm-form-grid-wrap:visible")
      .count();
    result.push({
      heading,
      grid,
      collapsed: sort(collapsed),
      expanded: sort(await fields()),
    });
  }
  return result;
}

async function main() {
  assert(
    TAXMATE_URL && TAXMATE_STATE && TAXMATE_CUSTOMER,
    "Provide a site, storage state and saved customer"
  );
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    const page = await browser.newPage({
      baseURL: TAXMATE_URL,
      storageState: TAXMATE_STATE,
    });
    for (const fresh of [true, false]) {
      const desk = await collect(page, true, fresh);
      const spa = await collect(page, false, fresh);
      assert.deepEqual(spa, desk);
      console.log(
        fresh ? "New" : "Saved",
        spa.length,
        "tabs matched including expanded fields and required flags"
      );
    }
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
