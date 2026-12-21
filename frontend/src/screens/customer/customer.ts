import type { DocTab, LayoutField } from "../../lib/docLayout";

type Data = Record<string, unknown>;

export function onHold(row: Data, today: string) {
  return !Number(row.disabled) && !!Number(row.on_hold) && (!row.release_date || String(row.release_date) > today);
}

export function changeCustomer(doc: Data, key: string, value: unknown): Data {
  const next = { ...doc, [key]: value };
  if (key === "restrict_to_companies" && !value) next.allowed_companies = [];
  if (key === "loyalty_program" && value) next.loyalty_program_tier = null;
  if (key === "customer_primary_contact" && !value) {
    next.email_id = "";
    next.mobile_no = "";
  }
  if (key === "customer_primary_address" && !value) next.primary_address = "";
  return next;
}

export const lookupTypes = new Set([
  "Gender",
  "User",
  "Tax Withholding Group",
  "Tax Withholding Category",
  "Sales Partner",
  "Market Segment",
  "Industry Type",
  "Language",
  "Sales Person",
]);

export function customerTabs(
  tabs: DocTab[],
  isNew: boolean,
  currency: string,
  lookup: string,
  addresses: string[],
  contacts: string[],
  showSeries = false,
  company = ""
) {
  function control(field: LayoutField): LayoutField {
    const f = { ...field };
    // Show Desk's marker. The active company remains mandatory at save time.
    if (f.desk_reqd !== undefined) f.reqd = f.desk_reqd;
    if (f.fieldtype === "Read Only") f.read_only = 1;
    if (f.columns) {
      f.rowActions = true;
      f.columns = f.columns.map(control);
      if (company && ["accounts", "credit_limits", "supplier_numbers"].includes(f.fieldname)) {
        f.initialCompany = company;
        for (const col of f.columns) {
          if (col.fieldname === "company") col.link_filters = { name: company };
        }
      }
    }
    if (f.fieldtype === "Link" && lookupTypes.has(f.options || "")) f.searchMethod = lookup;
    if (f.fieldname === "customer_primary_address" || f.fieldname === "customer_primary_contact") {
      const names = f.options === "Address" ? addresses : contacts;
      f.link_filters = { name: ["in", names.length ? names : [""]] };
    }
    if (f.options === "Account") {
      f.filterByCompany = true;
      f.link_filters = {
        account_type: "Receivable",
        is_group: 0,
        ...(f.fieldname === "account"
          ? { root_type: "Asset", account_currency: currency }
          : { root_type: "Liability" }),
      };
    }
    return f;
  }
  return tabs
    .filter(
      (tab) =>
        !isNew ||
        (tab.id !== "contact_and_address_tab" &&
          tab.id !== "overview_tab" &&
          tab.id !== "items_tab" &&
          !tab.is_connections)
    )
    .map((tab) => ({
      ...tab,
      sections: tab.sections
        ?.filter((section) => !section.hidden)
        .map((section) => ({
          ...section,
          columns: section.columns.map((col) =>
            col.filter((f) => f.fieldname !== "naming_series" || showSeries).map(control)
          ),
        })),
    }));
}
