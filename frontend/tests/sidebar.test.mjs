import test from "node:test";
import assert from "node:assert/strict";
import { remainingTabs, showTab } from "../src/lib/editorFields.ts";
import { buildNav } from "../src/lib/nav.ts";
import { fieldVisible } from "../src/lib/dependsOn.ts";

test("transaction controls remain unique without mutating shared templates", () => {
  const fields = [
    "items",
    "terms",
    "company",
    "custom_company",
    "amended_from",
    "workflow_state",
  ];
  const columns = fields.map((fieldname) => [{ fieldname }]);
  const tabs = [
    { fields, sections: [{ columns }, { columns: [columns[0]] }] },
    { fields: [] },
  ];
  const [tab, empty] = remainingTabs(tabs, ["items"]);
  assert.deepEqual(tab.fields, ["terms"]);
  assert.deepEqual(tab.sections, [{ columns: [columns[1]] }]);
  assert.equal(empty.sections, undefined);
  assert.equal(tabs[0].sections[0].columns.length, 6);
});

test("conditional tabs respond to document state and Desk scripts", () => {
  const visible = (type, id, doc = {}, fresh = true) =>
    showTab(type, { id }, doc, fresh);
  assert.equal(showTab("Item", { hidden: true }, {}, false), false);
  for (const type of ["Work Order", "Sales Order"]) {
    assert.equal(
      showTab(type, { is_connections: true }, {}, true),
      type === "Work Order"
    );
    assert.equal(showTab(type, { is_connections: true }, {}, false), true);
  }
  assert.equal(visible("Supplier", "contact_and_address_tab"), false);
  assert.equal(visible("Supplier", "contact_and_address_tab", {}, false), true);
  for (const doc of [{}, { variant_of: "template" }, { has_variants: 1 }]) {
    assert.equal(
      visible("Item", "variants_section", doc),
      !!Object.keys(doc).length
    );
  }
  for (const [purpose, is_return, supplier] of [
    ["Material Issue", 0, false],
    ["Material Transfer", 0, false],
    ["Material Transfer", 1, true],
    ["Send to Subcontractor", 0, true],
  ]) {
    assert.equal(
      visible("Stock Entry", "additional_costs_section", { purpose }),
      purpose !== "Material Issue"
    );
    assert.equal(
      visible("Stock Entry", "supplier_info_tab", { purpose, is_return }),
      supplier
    );
    assert.equal(visible("Stock Entry", "details"), true);
  }
  assert.equal(
    fieldVisible("eval:doc.status=='Failed';", { status: "Draft" }),
    false
  );
  assert.equal(
    fieldVisible("eval:doc.status=='Failed';", { status: "Failed" }),
    true
  );
});

test("role access and optional add-ons both constrain navigation", () => {
  const paths = (flags) => buildNav(flags).map((entry) => entry.to);
  assert.ok(paths({}).includes("/customers"));
  assert.ok(
    !paths({ sidebar_access: { "/customers": false } }).includes("/customers")
  );
  assert.ok(!paths({ enable_wps: false }).includes("/wps-agents"));
  assert.ok(
    !paths({
      enable_wps: true,
      sidebar_access: { "/wps-agents": false },
    }).includes("/wps-agents")
  );
});
