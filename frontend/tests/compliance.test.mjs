import test from "node:test";
import assert from "node:assert/strict";
import { invoicePath, logAction, logStatuses } from "../src/screens/compliance/logActions.ts";
import { validMembers, validPeriod } from "../src/screens/compliance/registerRules.ts";

const failed = { name: "LOG-1", company: "A", reference_doctype: "Sales Invoice", reference_name: "A/1", status: "Failed", uuid: "one", absence_reference: "case 1" };

test("Retry retains invoice type, record name and encoded route", () => {
  for (const [reference_doctype, base] of [["Sales Invoice", "invoices"], ["Purchase Invoice", "purchase-invoices"]]) {
    const row = { ...failed, reference_doctype };
    assert.equal(invoicePath(row), "/"+base+"/A%2F1");
    assert.deepEqual(logAction(row,"A"), { kind: "retry", args: { doctype: reference_doctype, docnames: ["A/1"] } });
  }
});
test("Retry requires company, reference, failed state, UUID and evidence", () => {
  for (const change of [{company:"B"}, {reference_doctype:"Other"}, {reference_name:""}, {status:"Draft"}, {uuid:""}, {absence_reference:"  "}, {absence_reference:null}]) {
    assert.equal(logAction({...failed,...change},"A"), null);
  }
  assert.equal(logAction(failed,""), null);
});
test("Sync identifies the TaxMate log and never retries a provider document", () => {
  assert.equal(logStatuses.length, 8);
  for (const status of logStatuses) {
    const result = logAction({...failed, asp_document_id:"external", status},"A");
    assert.deepEqual(result, ["Accepted","Rejected","Cancelled"].includes(status) ? null : {kind:"sync", args:{log_name:"LOG-1"}});
  }
});
test("Date ranges include same-day filings and reject incomplete or reversed dates", () => {
  assert.ok(validPeriod("2026-01-01","2026-01-01"));
  for (const pair of [["",""],["2026-01-01",""],["2026-02-01","2026-01-01"]]) assert.equal(validPeriod(...pair),false);
});
test("A group needs distinct complete members and one matching representative", () => {
  const a = {company:"A",from_date:"2026-01-01",to_date:"",is_representative:1};
  const b = {...a,company:"B",is_representative:0};
  assert.ok(validMembers("A",[a,b]));
  assert.equal(validMembers("B",[a,b]),false);
  for (const rows of [[a],[a,a],[a,{...b,company:"A"}],[a,b,{...b,company:""}],[a,{...b,from_date:""}],[a,{...b,to_date:"2025-01-01"}]]) assert.equal(validMembers("A",rows),false);
});
