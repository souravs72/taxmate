import assert from "node:assert/strict";
import test from "node:test";
import { groupReliefFields, registerFields } from "../src/lib/uaeRegisters.ts";

test("VAT columns prioritize period, filing deadline and net liability", () => {
  const allowed = new Set([
    "name",
    "company",
    "net_vat_due",
    "filing_due_date",
    "period_start",
    "period_end",
  ]);
  assert.deepEqual(registerFields("UAE VAT 201 Filing Log", allowed), [
    "period_start",
    "period_end",
    "filing_due_date",
    "net_vat_due",
  ]);
});

test("restricted metadata falls back to ID and never adds hidden fields", () => {
  const fields = new Set(["name", "deadline_status"]);
  assert.deepEqual(registerFields("UAE CT Filing Log", fields), [
    "name",
    "deadline_status",
  ]);
  assert.equal(registerFields("Customer", fields), null);
});

test("claim sections retain every site field once and respect visibility", () => {
  const fields = [
    "sales_invoice",
    "custom_reference",
    "write_off_date",
    "notification_date",
    "vat_amount",
    "notes",
  ].map((fieldname) => ({ fieldname }));
  const section = {
    id: "head",
    depends_on: "eval:doc.company",
    columns: [fields.slice(0, 2), fields.slice(2)],
  };
  const tabs = [{ sections: [section] }];
  const [result] = groupReliefFields(tabs, false);
  assert.deepEqual(
    result.sections.flatMap((s) => s.columns.flat()),
    fields
  );
  assert.equal(new Set(result.sections.map((s) => s.id)).size, 4);
  assert.ok(result.sections.every((s) => s.depends_on === section.depends_on));
  assert.equal(
    groupReliefFields(tabs, true)[0].sections[1].label,
    "الشطب والإخطار"
  );
  const partial = [{ sections: [{ columns: [[fields[0]]] }] }];
  assert.deepEqual(groupReliefFields(partial, false), partial);
});
