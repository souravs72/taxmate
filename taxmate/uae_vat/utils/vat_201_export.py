"""Accountant pack for a VAT 201 Filing Log (CSV + print; no EmaraTax API)."""

from __future__ import annotations

import csv

import frappe
from frappe import _
from frappe.utils import get_url_to_form, now_datetime
from frappe.utils.csvutils import UnicodeWriter

from taxmate.uae.evidence import save_file
from taxmate.uae_vat.utils.vat_201 import list_period_customs, list_period_invoices

EMARATAX_API_NOTE = (
	"As of 2026-09 the FTA has not published a public EmaraTax VAT 201 filing API. "
	"This pack is for portal typing and audit backup. TaxMate does not submit the return."
)


def export_accountant_pack(doc) -> dict:
	"""Attach box CSV + invoice listing CSV to the filing log."""
	doc.check_permission("write")
	frappe.has_permission("Company", "read", doc.company, throw=True)
	for source in ("Sales Invoice", "Purchase Invoice"):
		frappe.has_permission(source, "read", throw=True)
		frappe.has_permission(source, "export", throw=True)
	if not doc.boxes:
		frappe.throw(_("Generate the VAT 201 boxes before exporting the accountant pack."))

	stamp = now_datetime().strftime("%Y%m%d%H%M%S")
	box_name = f"VAT201-boxes-{doc.name}-{stamp}.csv"
	inv_name = f"VAT201-invoices-{doc.name}-{stamp}.csv"
	customs_name = f"VAT201-customs-{doc.name}-{stamp}.csv"

	save_file(box_name, _boxes_csv(doc), doc.doctype, doc.name, is_private=1, df="taxmate_accountant_pack")
	save_file(inv_name, _invoices_csv(doc), doc.doctype, doc.name, is_private=1, df="taxmate_accountant_pack")
	save_file(
		customs_name, _customs_csv(doc), doc.doctype, doc.name, is_private=1, df="taxmate_accountant_pack"
	)
	pdf_attached = _attach_worksheet_pdf(doc, stamp)

	parts = [_("Accountant pack attached: boxes CSV, invoice listing, and customs listing.")]
	if pdf_attached:
		parts.append(_("VAT 201 worksheet PDF attached."))
	else:
		parts.append(_("Print this log with UAE VAT 201 Worksheet for the PDF worksheet."))

	return {
		"message": " ".join(parts),
		"emaratax_api": EMARATAX_API_NOTE,
		"form_url": get_url_to_form(doc.doctype, doc.name),
		"pdf_attached": pdf_attached,
	}


def _attach_worksheet_pdf(doc, stamp: str) -> bool:
	if not frappe.db.exists("Print Format", "UAE VAT 201 Worksheet"):
		return False
	try:
		pdf = frappe.get_print(doc.doctype, doc.name, print_format="UAE VAT 201 Worksheet", as_pdf=True)
	except Exception:
		frappe.log_error(title="VAT 201 worksheet PDF failed")
		return False
	save_file(
		f"VAT201-worksheet-{doc.name}-{stamp}.pdf",
		pdf,
		doc.doctype,
		doc.name,
		is_private=1,
		df="taxmate_accountant_pack",
	)
	return True


def _boxes_csv(doc) -> str:
	writer = UnicodeWriter(quoting=csv.QUOTE_MINIMAL)
	writer.writerow(["Company", doc.company])
	writer.writerow(["TRN", doc.get("company_trn") or ""])
	writer.writerow(["Period Start", doc.period_start])
	writer.writerow(["Period End", doc.period_end])
	writer.writerow(["Due Date", doc.filing_due_date])
	writer.writerow(["Annual input VAT adjustment included in Box 9", doc.get("annual_adjustment") or 0])
	writer.writerow([])
	writer.writerow(["Box", "Legend", "Amount (AED)", "VAT Amount (AED)"])
	for row in doc.boxes:
		writer.writerow([row.box_no, row.legend, row.amount, row.vat_amount])
	writer.writerow([])
	writer.writerow(["Note", EMARATAX_API_NOTE])
	return writer.getvalue()


def _scope(doc):
	if doc.get("include_group_members") and doc.get("vat_group"):
		from taxmate.uae_vat.utils.vat_group import member_windows

		frappe.has_permission("UAE VAT Group", "read", doc.vat_group, throw=True)
		return member_windows(doc.vat_group, doc.period_start, doc.period_end)
	return [(doc.company, doc.period_start, doc.period_end)]


def _invoices_csv(doc) -> str:
	writer = UnicodeWriter(quoting=csv.QUOTE_MINIMAL)
	writer.writerow(
		[
			"Company",
			"Doctype",
			"Name",
			"Posting Date",
			"Party",
			"Emirate",
			"Net (AED)",
			"UAE VAT (AED)",
			"Box 9 Recoverable",
			"Is Return",
			"Excluded within VAT group",
		]
	)
	from taxmate.uae_vat.utils.vat_group import internal_vouchers

	windows = _scope(doc)
	for company, start, end in windows:
		internal = internal_vouchers(company, start, end, windows) if doc.get("include_group_members") else {}
		for row in list_period_invoices(company, start, end):
			writer.writerow(
				[
					company,
					row.get("doctype"),
					row.get("name"),
					row.get("posting_date"),
					row.get("party"),
					row.get("vat_emirate") or "",
					row.get("base_net_total") or 0,
					row.get("uae_vat_amount") or 0,
					row.get("recoverable_standard_rated_expenses") or "",
					row.get("is_return") or 0,
					int(row.get("name") in internal.get(row.get("doctype"), ())),
				]
			)
	return writer.getvalue()


def _customs_csv(doc) -> str:
	writer = UnicodeWriter(quoting=csv.QUOTE_MINIMAL)
	writer.writerow(
		[
			"Company",
			"Name",
			"Declaration Date",
			"Declaration Number",
			"Box",
			"Taxable (AED)",
			"Import VAT (AED)",
		]
	)
	for company, start, end in _scope(doc):
		for row in list_period_customs(company, start, end):
			writer.writerow(
				[
					company,
					row.get("name"),
					row.get("posting_date"),
					row.get("declaration_number"),
					"7" if row.get("is_adjustment") else "6",
					row.get("taxable_amount") or 0,
					row.get("vat_amount") or 0,
				]
			)
	return writer.getvalue()
