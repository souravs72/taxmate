import assert from "node:assert/strict";
import test from "node:test";
import { registerFields } from "../src/lib/uaeRegisters.ts";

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
