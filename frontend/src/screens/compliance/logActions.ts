export const logStatuses = ["Failed", "Rejected", "Queued", "Submitted", "Generated", "Accepted", "Cancelled", "Draft"];

export type LogRow = {
  name: string;
  status?: string;
  reference_name?: string;
  reference_doctype?: string;
  company?: string;
  modified?: string;
  asp_document_id?: string;
  uuid?: string;
  absence_reference?: string;
};

export function invoicePath(row: LogRow) {
  const base = row.reference_doctype === "Sales Invoice" ? "/invoices"
    : row.reference_doctype === "Purchase Invoice" ? "/purchase-invoices" : null;
  return base && row.reference_name ? base + "/" + encodeURIComponent(row.reference_name) : null;
}

export function logAction(row: LogRow, company: string) {
  if (!company || row.company !== company || !invoicePath(row)) return null;
  if (row.asp_document_id) {
    if (["Accepted", "Rejected", "Cancelled"].includes(row.status ?? "")) return null;
    return { kind: "sync", args: { log_name: row.name } } as const;
  }
  if (row.status !== "Failed" || !row.uuid || !row.absence_reference?.trim()) return null;
  return {
    kind: "retry",
    args: { doctype: row.reference_doctype!, docnames: [row.reference_name!] },
  } as const;
}
