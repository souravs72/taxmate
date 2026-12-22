# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

"""Live Corporate Tax worksheet from GL + elections (does not file)."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import getdate


def execute(filters=None):
	if not frappe.has_permission("UAE CT Filing Log", "read"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	filters = filters or {}
	columns = get_columns()
	if not filters.get("company") or not filters.get("from_date") or not filters.get("to_date"):
		return columns, []
	if getdate(filters["from_date"]) > getdate(filters["to_date"]):
		frappe.throw(_("From Date cannot be after To Date."))
	if not frappe.has_permission("Company", "read", filters["company"]):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	from taxmate.uae_corporate_tax.utils.corporate_tax import compute_ct

	match = frappe.get_list(
		"UAE CT Filing Log",
		filters={
			"company": filters["company"],
			"period_start": filters["from_date"],
			"period_end": filters["to_date"],
			"docstatus": ["<", 2],
		},
		pluck="name",
		limit=1,
	)
	log = frappe.get_doc("UAE CT Filing Log", match[0]) if match else None
	if log:
		log.check_permission("read")
		if log.docstatus == 1:
			return columns, [
				{"line": _(label), "amount": log.get(key), "note": _("Filed snapshot")}
				for label, key in (
					("Regime", "regime"),
					("Revenue", "revenue"),
					("Expenses", "expenses"),
					("Accounting profit", "accounting_profit"),
					("Taxable profit", "taxable_profit"),
					("Tax payable", "tax_payable"),
					("Filing due", "filing_due_date"),
				)
			]
	result = compute_ct(
		filters["company"],
		filters["from_date"],
		filters["to_date"],
		adjustments=log.adjustments if log else None,
		review=log.as_dict() if log else None,
		elect_sbr=log.elect_small_business_relief if log else int(filters.get("elect_sbr") or 0),
		elect_qfzp=log.elect_qfzp if log else int(filters.get("elect_qfzp") or 0),
	)
	rows = [
		("Regime", result["regime"], ""),
		("Revenue", result["revenue"], _("SBR tests this, not profit")),
		("Expenses", result["expenses"], ""),
		("Accounting profit", result["accounting_profit"], _("From posted GL")),
		("Taxable profit", result["taxable_profit"], _("After add-backs / deductions on a Filing Log")),
		("Tax payable", result["tax_payable"], _("AED")),
	]
	if result.get("qfzp_elected"):
		rows.extend(
			[
				("Qualifying revenue", result["qualifying_revenue"], _("QFZP")),
				("Non-qualifying revenue", result["non_qualifying_revenue"], _("Includes unclassified")),
				("De minimis limit", result["de_minimis_limit"], _("Lower of 5% and AED 5m")),
				("De minimis passed", _("Yes") if result["de_minimis_passed"] else _("No"), ""),
			]
		)
	rows.append(("Filing due", result["filing_due_date"], _("Tax period end + 9 months")))
	data = [{"line": label, "amount": amount, "note": note} for label, amount, note in rows]
	return columns, data


def get_columns():
	return [
		{"fieldname": "line", "label": _("Line"), "fieldtype": "Data", "width": 220},
		{"fieldname": "amount", "label": _("Value"), "fieldtype": "Data", "width": 180},
		{"fieldname": "note", "label": _("Note"), "fieldtype": "Data", "width": 320},
	]
