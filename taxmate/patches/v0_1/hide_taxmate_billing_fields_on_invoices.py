"""Hide TaxMate's subscription billing fields on Sales Invoices that are not subscription bills.

The fields are read-only and only set by taxmate.billing.checkout. Clients'
own invoices showed empty "TaxMate Plan" / "TaxMate Billing Cycle" rows.
"""

from __future__ import annotations

import frappe

_DEPENDS_ON = {
	"custom_taxmate_company": "eval:doc.custom_taxmate_company",
	"custom_taxmate_plan": "eval:doc.custom_taxmate_plan",
	"custom_taxmate_billing_cycle": "eval:doc.custom_taxmate_plan",
}


def execute():
	for fieldname, depends_on in _DEPENDS_ON.items():
		name = frappe.db.get_value("Custom Field", {"dt": "Sales Invoice", "fieldname": fieldname})
		if name:
			frappe.db.set_value("Custom Field", name, "depends_on", depends_on)
	frappe.clear_cache(doctype="Sales Invoice")
