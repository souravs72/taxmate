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

import { sourcePath } from "../src/screens/compliance/registerRules.ts";
import { complianceRoute } from "../src/lib/nav.ts";

test("Notice links are restricted to known filing routes and encode document IDs", () => {
  for (const [dt, base] of [["UAE VAT 201 Filing Log","vat-201"],["UAE CT Filing Log","ct-filings"],["UAE ESR Filing","esr"]]) {
    const target = sourcePath(dt,"A/B ?");
    assert.equal(target,"/"+base+"/A%2FB%20%3F");
    assert.equal(complianceRoute(target),"/"+base);
    assert.equal(sourcePath(dt,""),null);
  }
  assert.equal(sourcePath("Company","A"),null);
  assert.equal(complianceRoute("/customers"),null);
  assert.equal(complianceRoute("/uae-readiness"),"/uae-readiness");
});

import { actionRequest, availableAction } from "../src/screens/compliance/lifecycle.ts";

test("Only the allowed transition is offered at each register stage", () => {
  for (const [status, action] of [[0, "submit"], [1, "cancel"], [2, "amend"]]) {
    assert.equal(availableAction(status, { [action]: true }), action);
    assert.equal(availableAction(status, { [action]: false }), null);
    assert.equal(availableAction(status), null);
  }
  for (const invalid of [undefined, null, "", 3]) assert.equal(availableAction(invalid, { submit: true }), null);
});

test("Submission uses the saved revision. Cancellation and amendment bind the reviewed record", () => {
  const doc = { doctype: "UAE Customs Declaration", name: "CD-1", modified: "2026-12-22 13:13:00" };
  for (const action of ["submit", "cancel", "amend"]) {
    assert.deepEqual(actionRequest(action,doc.doctype,doc.name,doc.modified), action === "submit" ? {doc} : doc);
    for (const revision of [null, undefined, "", "  "]) assert.equal(actionRequest(action,doc.doctype,doc.name,revision),null);
    assert.equal(actionRequest(action,"",doc.name,doc.modified),null);
    assert.equal(actionRequest(action,doc.doctype,"",doc.modified),null);
  }
});

test("related tax reviews use the compliance guard for lists, creation and records", () => {
  for (const path of ["/ct-settings", "/ct-exemptions", "/vat-registration", "/excise-filings"]) {
    for (const suffix of ["", "/new", "/record"]) {
      assert.equal(complianceRoute(path + suffix), path);
    }
  }
});
