import test from "node:test";
import assert from "node:assert/strict";
import {
  canSubmitSales,
  allowedDashModes,
  canCancelSales,
  canManageUsers,
  spaRolesOf,
} from "../src/lib/roles.ts";

test("manager marker is sufficient for operations and grants no financial approval", () => {
  const roles = ["TaxMate Manager"];
  assert.deepEqual(spaRolesOf({ roles }), ["manager"]);
  assert.equal(canManageUsers({ roles }), false);
  assert.equal(canCancelSales(roles), false);
  for (const dt of [
    "Quotation",
    "Sales Order",
    "Delivery Note",
    "Purchase Order",
    "Purchase Receipt",
    "Supplier Quotation",
    "Material Request",
    "Request for Quotation",
    "Pick List",
    "Stock Entry",
  ]) {
    assert.equal(canSubmitSales(roles, dt), true);
    assert.equal(
      canSubmitSales(["TaxMate Accounts User", "Accounts User"], dt),
      false
    );
    assert.equal(
      canSubmitSales(["TaxMate Owner", "Accounts Manager"], dt),
      true
    );
  }
  for (const dt of [
    "",
    "Sales Invoice",
    "Journal Entry",
    "Payment Entry",
    "UAE VAT 201 Filing Log",
  ]) {
    assert.equal(canSubmitSales(roles, dt), false);
  }
});

test("manager has an exclusive approvals dashboard", () => {
  assert.deepEqual(
    allowedDashModes({ user: "employee", roles: ["TaxMate Manager"] }),
    ["manager"]
  );
  assert.deepEqual(
    allowedDashModes({ user: "staff", roles: ["TaxMate Auditor"] }),
    ["accountant"]
  );
});
