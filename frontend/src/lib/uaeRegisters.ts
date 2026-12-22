// Preferences remain authoritative. Resolve defaults only against readable Frappe metadata.
const layouts = new Map([
  ["UAE VAT 201 Filing Log", "period_start period_end filing_due_date status deadline_status net_vat_due"],
  ["UAE CT Filing Log", "period_start period_end filing_due_date deadline_status regime tax_payable"],
  ["UAE ESR Filing", "financial_year_start financial_year_end status notification_due_date report_due_date"],
  ["UAE UBO Register", "company licence_authority last_reviewed_on status"],
  ["UAE Late Filing Notice", "obligation due_date status source_name"],
  ["UAE VAT Group", "group_trn representative_company election_date"],
  ["UAE Related Party", "party party_type relationship documentation_complete"],
  ["UAE Bad Debt Relief", "sales_invoice due_date write_off_date taxable_amount vat_amount"],
  ["UAE Customs Declaration", "declaration_number posting_date supplier purchase_invoice taxable_amount vat_amount"],
  ["UAE Capital Goods Adjustment", "period_start period_end adjustment_amount adjustment_vat"],
]);

export function registerFields(doctype: string, readable: ReadonlySet<string>) {
  const fields = layouts.get(doctype)?.split(" ");
  if (!fields) return null;
  if (!readable.has(fields[0])) fields[0] = "name";
  return fields.filter(field => readable.has(field));
}
