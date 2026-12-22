"""Enforce documented domestic reverse charge on classified invoices."""

import frappe
from frappe import _
from frappe.utils import flt, getdate

from taxmate.uae.constants import UAE_COUNTRY
from taxmate.uae.validation import is_valid_uae_trn, normalize_trn
from taxmate.uae_vat.utils.domestic_rcm import SECTORS, check_domestic_supply


def before_submit(doc, method=None):
	if frappe.get_cached_value("Company", doc.company, "country") != UAE_COUNTRY:
		return
	names = {row.item_tax_template for row in doc.items if row.get("item_tax_template")}
	templates = (
		{
			r.name: r
			for r in frappe.get_all(
				"Item Tax Template",
				filters={"name": ["in", list(names)]},
				fields=["name", "company", "uae_vat_category", "uae_rcm_nature"],
			)
		}
		if names
		else {}
	)
	sectors = {r.uae_rcm_nature for r in templates.values()}
	if any(t.uae_vat_category == "Reverse Charge" and not t.uae_rcm_nature for t in templates.values()):
		frappe.throw(_("Classify reverse charge items by sector before submission."))
	original = None
	if (
		doc.get("is_return")
		and doc.get("return_against")
		and frappe.db.get_value(doc.doctype, doc.return_against, "uae_rcm_purpose")
	):
		original = frappe.get_doc(doc.doctype, doc.return_against)
		original.check_permission("read")
	if not original and not sectors.intersection(SECTORS) and not doc.get("uae_rcm_purpose"):
		return
	if (
		len(sectors) != 1
		or not sectors.issubset(SECTORS)
		or any(row.get("item_tax_template") not in templates for row in doc.items)
		or any(t.company != doc.company or t.uae_vat_category != "Reverse Charge" for t in templates.values())
	):
		frappe.throw(
			_("Separate domestic reverse charge supplies by sector. Check each company tax template.")
		)
	purchase = doc.doctype == "Purchase Invoice"
	if purchase and (doc.reverse_charge != "Y" or not 0 <= flt(doc.recoverable_reverse_charge) <= 100):
		frappe.throw(_("Enable reverse charge and verify the recoverable percentage."))
	if purchase:
		from taxmate.uae_vat.utils.recoverability import recovery_map_for_templates

		rates = set(recovery_map_for_templates(list(names)).values())
		if rates != {flt(doc.recoverable_reverse_charge)}:
			frappe.throw(
				_("Separate purchases with different recovery rates and reconcile the template percentage.")
			)
	if doc.get("uae_customs_declaration"):
		frappe.throw(_("Use the customs workflow for imports."))
	sign = 1
	if doc.get("is_return"):
		party_field = "supplier" if purchase else "customer"
		if (
			not original
			or original.docstatus != 1
			or original.company != doc.company
			or original.get(party_field) != doc.get(party_field)
			or not {(r.item_code, r.item_tax_template) for r in doc.items}.issubset(
				{(r.item_code, r.item_tax_template) for r in original.items}
			)
			or (purchase and doc.recoverable_reverse_charge != original.recoverable_reverse_charge)
		):
			frappe.throw(
				_("Match the return to the original domestic supply, tax templates and recovery rate.")
			)
		for key in (
			"uae_rcm_purpose",
			"uae_rcm_supply",
			"uae_rcm_declared",
			"uae_rcm_verified",
			"uae_rcm_evidence",
		):
			doc.set(key, original.get(key))
		sign = -1
	if not doc.get("uae_rcm_supply") or not (doc.get("uae_rcm_evidence") or "").strip():
		frappe.throw(
			_("Record the domestic supply date and retained declarations and verification reference.")
		)
	party_type, party = ("Supplier", doc.supplier) if purchase else ("Customer", doc.customer)
	frappe.has_permission(party_type, "read", party, throw=True)
	own = normalize_trn(frappe.db.get_value("Company", doc.company, "tax_id"))
	other = normalize_trn(frappe.db.get_value(party_type, party, "tax_id"))
	if not is_valid_uae_trn(own) or not is_valid_uae_trn(other) or own == other:
		frappe.throw(_("Verify distinct UAE VAT registrations for the supplier and recipient."))
	accounts = set(
		frappe.get_all(
			"UAE VAT Account",
			filters={"parent": doc.company, "parenttype": "UAE VAT Settings"},
			pluck="account",
		)
	)
	if not accounts:
		frappe.throw(_("Configure the company VAT accounts before posting domestic reverse charge."))
	charged = 0
	for tax in doc.taxes:
		value = sign * flt(tax.base_tax_amount_after_discount_amount)
		if value and (tax.account_head not in accounts or tax.get("add_deduct_tax") == "Deduct" or value < 0):
			frappe.throw(_("Separate charges and reconcile domestic VAT with the company VAT accounts."))
		charged += value
	try:
		check_domestic_supply(
			next(iter(sectors)),
			doc.uae_rcm_purpose,
			getdate(doc.uae_rcm_supply),
			getdate(doc.uae_rcm_declared) if doc.uae_rcm_declared else None,
			getdate(doc.uae_rcm_verified) if doc.uae_rcm_verified else None,
			getdate(doc.posting_date),
			sign * doc.base_net_total,
			flt(charged, 2),
			purchase,
		)
	except ValueError as exc:
		frappe.throw(str(exc))
