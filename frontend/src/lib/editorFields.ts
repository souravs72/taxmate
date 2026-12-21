import type { DocTab } from "./docLayout";

/** The transaction editor owns its calculated fields and line tables. */
export function remainingTabs(tabs: DocTab[], managed: string[]) {
  const exclude = new Set(["company", "custom_company", "amended_from", "workflow_state", ...managed]);
  return tabs.map(tab => ({
    ...tab,
    fields: tab.fields.filter(key => !exclude.has(key)),
    sections: tab.sections?.map(section => ({
      ...section,
      columns: section.columns.map(col => col.filter(f => !exclude.has(f.fieldname))).filter(col => col.length),
    })).filter(section => section.columns.length),
  }));
}

export function showTab(doctype: string, tab: DocTab, doc: Record<string, unknown>, fresh: boolean) {
  if (tab.hidden) return false;
  if (fresh && tab.is_connections) return doctype === "Work Order";
  if (fresh && doctype === "Supplier" && tab.id === "contact_and_address_tab") return false;
  if (doctype === "Stock Entry") {
    if (tab.id === "additional_costs_section") return doc.purpose !== "Material Issue";
    if (tab.id === "supplier_info_tab") {
      return doc.purpose === "Send to Subcontractor" || (doc.purpose === "Material Transfer" && !!doc.is_return);
    }
  }
  if (doctype === "Item" && tab.id === "variants_section") return !!(doc.has_variants || doc.variant_of);
  return true;
}
