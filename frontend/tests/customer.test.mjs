import test from "node:test";
import assert from "node:assert/strict";
import {
  changeCustomer,
  customerTabs,
  onHold,
} from "../src/screens/customer/customer.ts";
import { fieldVisible, fieldRequired } from "../src/lib/dependsOn.ts";

test("hold expires at the start of the site release date and never overrides disabled", () => {
  const today = "2026-12-21";
  assert.equal(onHold({}, today), false);
  assert.equal(onHold({ on_hold: 1 }, today), true);
  assert.equal(onHold({ on_hold: 1, disabled: 1 }, today), false);
  for (const [release_date, active] of [
    ["2026-12-22", true],
    [today, false],
    ["2026-12-20", false],
  ]) {
    assert.equal(onHold({ on_hold: "1", release_date }, today), active);
  }
});

test("clearing links and restrictions removes dependent values without mutating the saved document", () => {
  const doc = {
    allowed_companies: [{ company: "A" }],
    email_id: "email",
    mobile_no: "phone",
    primary_address: "line",
    loyalty_program_tier: "old",
  };
  assert.deepEqual(
    changeCustomer(doc, "restrict_to_companies", 0).allowed_companies,
    []
  );
  assert.equal(
    changeCustomer(doc, "loyalty_program", "new").loyalty_program_tier,
    null
  );
  const cleared = changeCustomer(doc, "customer_primary_contact", "");
  assert.equal(cleared.email_id, "");
  assert.equal(cleared.mobile_no, "");
  assert.equal(
    changeCustomer(doc, "customer_primary_address", "").primary_address,
    ""
  );
  assert.equal(changeCustomer(doc, "customer_name", "test").email_id, "email");
  assert.equal(doc.allowed_companies.length, 1);
});

test("Customer conditions consume the full expression even if the first operand decides the result", () => {
  const rule = "eval: doc.is_internal_customer && doc.represents_company";
  assert.equal(
    fieldVisible(rule, { is_internal_customer: 0, represents_company: "A" }),
    false
  );
  assert.equal(
    fieldVisible(rule, { is_internal_customer: 1, represents_company: "A" }),
    true
  );
  assert.equal(
    fieldVisible("eval:(doc.a || doc.b) && doc.c", { a: 1, c: 0 }),
    false
  );
  const licence = {
    mandatory_depends_on:
      "eval:doc.legal_registration_identifier_type=='TL' || (doc.trade_license_number && !doc.legal_registration_identifier_type)",
  };
  assert.equal(fieldRequired(licence, {}), false);
  assert.equal(fieldRequired(licence, { trade_license_number: "123" }), true);
  assert.equal(
    fieldRequired(licence, { legal_registration_identifier_type: "TL" }),
    true
  );
});

test("new and saved tabs, linked parties and child account filters match the Desk states", () => {
  const tabs = [
    "overview_tab",
    "details_tab",
    "contact_and_address_tab",
    "accounting_tab",
    "tax_tab",
    "items_tab",
    "settings_tab",
    "sales_team_tab",
    "portal_users_tab",
    "more_info_tab",
    "connections_tab",
  ].map((id) => ({ id, is_connections: id === "connections_tab" }));
  const fields = [
    { fieldname: "customer_primary_contact", options: "Contact" },
    { fieldname: "customer_primary_address", options: "Address" },
    {
      fieldname: "accounts",
      columns: [
        { fieldname: "account", options: "Account" },
        { fieldname: "advance_account", options: "Account" },
      ],
    },
    { fieldname: "account_manager", fieldtype: "Link", options: "User" },
    { fieldtype: "Link" },
    { fieldname: "naming_series", fieldtype: "Select" },
  ];
  tabs[1].sections = [{ columns: [fields] }];
  tabs[1].sections.push({ hidden: true, columns: [[{ fieldname: "hidden" }]] });
  fields[0].desk_reqd = 0;
  const fresh = customerTabs(tabs, true, "AED", "lookup", [], []);
  assert.deepEqual(
    fresh.map((t) => t.id),
    [
      "details_tab",
      "accounting_tab",
      "tax_tab",
      "settings_tab",
      "sales_team_tab",
      "portal_users_tab",
      "more_info_tab",
    ]
  );
  assert.deepEqual(fresh[0].sections[0].columns[0][0].link_filters.name, [
    "in",
    [""],
  ]);
  const saved = customerTabs(tabs, false, "USD", "lookup", ["A"], ["C"]);
  assert.equal(saved.length, 11);
  assert.equal(saved[1].sections.length, 1);
  assert.equal(saved[1].sections[0].columns[0][0].reqd, 0);
  assert.equal(
    saved[1].sections[0].columns[0].some(
      (f) => f.fieldname === "naming_series"
    ),
    false
  );
  const series = customerTabs(tabs, true, "AED", "lookup", [], [], true);
  assert.equal(
    series[0].sections[0].columns[0].at(-1).fieldname,
    "naming_series"
  );
  const [contact, address, accounts, manager] = saved[1].sections[0].columns[0];
  assert.deepEqual(contact.link_filters.name, ["in", ["C"]]);
  assert.deepEqual(address.link_filters.name, ["in", ["A"]]);
  assert.equal(accounts.columns[0].link_filters.account_currency, "USD");
  assert.equal(accounts.columns[1].link_filters.root_type, "Liability");
  assert.equal(manager.searchMethod, "lookup");
  assert.equal(fields[0].link_filters, undefined);
});

import {
  conditions,
  filterValue,
  customerCsv,
} from "../src/screens/customer/customerList.ts";

test("URL filters reject malformed values, inaccessible fields and unknown operators", () => {
  for (const raw of [
    "",
    "{",
    "null",
    '[1,[],["a","=",2],["a","="," "],["b","=","x"],["a","bad","x"],["a","is","bad"]]',
  ]) {
    assert.deepEqual(conditions(raw, ["a"]), []);
  }
  assert.deepEqual(
    conditions('[["a","is","set"],["a","not like","term"]]', ["a"]).map(
      filterValue
    ),
    [
      ["a", "is", "set"],
      ["a", "not like", "%term%"],
    ]
  );
});

test("CSV preserves quotes, Arabic and numbers, neutralizes formulas and only exports chosen fields", () => {
  assert.equal(
    customerCsv(
      [
        { a: 'عميل "1"', hidden: "private" },
        { a: " =1" },
        { a: -12 },
        { a: "\tcmd" },
        {},
      ],
      [{ fieldname: "a", label: "Client" }]
    ),
    '\ufeff"Client"\r\n"عميل ""1"""\r\n"\' =1"\r\n"-12"\r\n"\'\tcmd"\r\n""'
  );
});

test("read-only types and company defaults match Desk without seeding restriction rows", () => {
  const fields = [
    "accounts",
    "credit_limits",
    "supplier_numbers",
    "allowed_companies",
  ].map((fieldname) => ({
    fieldname,
    columns: [{ fieldname: "company" }, { fieldname: "other" }],
  }));
  fields.push({ fieldname: "email_id", fieldtype: "Read Only", read_only: 0 });
  const tabs = [{ id: "details", sections: [{ columns: [fields] }] }];
  const result = customerTabs(
    tabs,
    false,
    "AED",
    "lookup",
    [],
    [],
    false,
    "Active"
  )[0].sections[0].columns[0];
  for (const table of result.slice(0, 3)) {
    assert.equal(table.initialCompany, "Active");
    assert.deepEqual(table.columns[0].link_filters, { name: "Active" });
    assert.equal(table.columns[1].link_filters, undefined);
  }
  assert.equal(result[3].initialCompany, undefined);
  assert.equal(result[4].read_only, 1);
  assert.equal(fields[4].read_only, 0);
});

import { changeRows } from "../src/lib/gridRows.ts";

test("grid rows preserve identity only when moving, and retain contiguous indices", () => {
  const field = {
    options: "Child",
    initialCompany: "A",
    columns: [
      { fieldname: "amount" },
      { fieldname: "computed", read_only: 1 },
      { fieldname: "virtual", is_virtual: 1 },
      { fieldname: "unset" },
    ],
  };
  const rows = [{ name: "old", idx: 1, amount: 9, computed: 3, virtual: 1 }];
  const copy = changeRows(rows, field, 0, "duplicate");
  assert.deepEqual(copy[1], {
    doctype: "Child",
    idx: 2,
    company: "A",
    amount: 9,
  });
  assert.deepEqual(changeRows(rows, {}, 0, "duplicate")[1], {
    doctype: undefined,
    idx: 2,
  });
  assert.equal(changeRows(copy, field, 0, "up"), copy);
  assert.equal(changeRows(copy, field, 1, "down"), copy);
  assert.equal(changeRows(copy, field, 0, "down")[1].name, "old");
  assert.equal(changeRows(copy, field, 1, "up")[1].name, "old");
  assert.equal(changeRows(rows, field, 0, "above")[1].idx, 2);
  assert.deepEqual(changeRows(copy, field, 1, "remove"), rows);
  assert.deepEqual(changeRows([], field, -1, "below"), [
    { doctype: "Child", idx: 1, company: "A" },
  ]);
  assert.equal(rows.length, 1);
});
