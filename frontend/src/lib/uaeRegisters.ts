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

// Group only fields supplied by the site's layout. Keep custom fields and all
// visibility rules, including those on the original section.
export function groupReliefFields(tabs: import("./docLayout").DocTab[], ar: boolean) {
  const dates = new Set(["supply_date", "write_off_date", "claim_date", "notification_date", "notification_reference", "prior_vat_reference"]);
  const amounts = new Set(["unpaid_vat", "taxable_amount", "vat_amount"]);
  const evidence = new Set(["evidence", "notes"]);
  return tabs.map(tab => ({
    ...tab,
    sections: tab.sections?.flatMap(section => {
      const fields = section.columns.flat();
      if (!fields.some(f => f.fieldname === "sales_invoice") ||
          !fields.some(f => f.fieldname === "write_off_date")) return [section];
      const groups = [
        { label: section.label || (ar ? "الفاتورة الأصلية" : "Original invoice"), fields: fields.filter(f =>
          !dates.has(f.fieldname) && !amounts.has(f.fieldname) && !evidence.has(f.fieldname)) },
        { label: ar ? "الشطب والإخطار" : "Write-off and notification", fields: fields.filter(f => dates.has(f.fieldname)) },
        { label: ar ? "مبالغ المطالبة" : "Claim amounts", fields: fields.filter(f => amounts.has(f.fieldname)) },
        { label: ar ? "المستندات الداعمة" : "Supporting evidence", fields: fields.filter(f => evidence.has(f.fieldname)) },
      ];
      return groups.flatMap((group, i) => group.fields.length ? [{
        ...section, id: i ? section.id + "-relief-" + i : section.id, label: group.label, columns: [group.fields],
      }] : []);
    }),
  }));
}
