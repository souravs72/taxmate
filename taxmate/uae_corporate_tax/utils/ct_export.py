"""Accountant pack for a CT Filing Log (CSV + print; no FTA e-file API)."""

from __future__ import annotations

import csv

import frappe
from frappe import _
from frappe.utils import get_url_to_form, now_datetime
from frappe.utils.csvutils import UnicodeWriter

from taxmate.uae.evidence import save_file
from taxmate.uae_corporate_tax.constants import FTA_RETURN_NOTE
from taxmate.uae_corporate_tax.utils.corporate_tax import list_related_party_invoices


def export_accountant_pack(doc) -> dict:
	doc.check_permission("write")
	frappe.has_permission("Company", "read", doc.company, throw=True)
	for source in ("Sales Invoice", "Purchase Invoice"):
		frappe.has_permission(source, "read", throw=True)
		frappe.has_permission(source, "export", throw=True)
	if not doc.generated_on:
		frappe.throw(_("Generate the Corporate Tax worksheet before exporting the accountant pack."))

	stamp = now_datetime().strftime("%Y%m%d%H%M%S")
	save_file(
		f"CT-worksheet-{doc.name}-{stamp}.csv",
		_worksheet_csv(doc),
		doc.doctype,
		doc.name,
		is_private=1,
		df="taxmate_accountant_pack",
	)
	save_file(
		f"CT-adjustments-{doc.name}-{stamp}.csv",
		_adjustments_csv(doc),
		doc.doctype,
		doc.name,
		is_private=1,
		df="taxmate_accountant_pack",
	)
	save_file(
		f"CT-related-parties-{doc.name}-{stamp}.csv",
		_related_party_csv(doc),
		doc.doctype,
		doc.name,
		is_private=1,
		df="taxmate_accountant_pack",
	)
	pdf_attached = _attach_worksheet_pdf(doc, stamp)
	parts = [_("Accountant pack attached: worksheet CSV, adjustments, and related-party listing.")]
	if pdf_attached:
		parts.append(_("CT worksheet PDF attached."))
	return {
		"message": " ".join(parts),
		"fta_api": FTA_RETURN_NOTE,
		"form_url": get_url_to_form(doc.doctype, doc.name),
		"pdf_attached": pdf_attached,
	}


def _attach_worksheet_pdf(doc, stamp: str) -> bool:
	if not frappe.db.exists("Print Format", "UAE CT Worksheet"):
		return False
	try:
		pdf = frappe.get_print(doc.doctype, doc.name, print_format="UAE CT Worksheet", as_pdf=True)
	except Exception:
		frappe.log_error(title="CT worksheet PDF failed")
		return False
	save_file(
		f"CT-worksheet-{doc.name}-{stamp}.pdf",
		pdf,
		doc.doctype,
		doc.name,
		is_private=1,
		df="taxmate_accountant_pack",
	)
	return True


def _worksheet_csv(doc) -> str:
	writer = UnicodeWriter(quoting=csv.QUOTE_MINIMAL)
	writer.writerow(["Company", doc.company])
	writer.writerow(["TRN", doc.get("company_trn") or ""])
	writer.writerow(["Period Start", doc.period_start])
	writer.writerow(["Period End", doc.period_end])
	writer.writerow(["Due Date", doc.filing_due_date])
	writer.writerow(["Regime", doc.regime])
	if doc.get("fund_test"):
		writer.writerow(["Investment", doc.fund_kind, "Ref " + doc.fund_statement])
		for key in ("fund_distribution", "fund_net", "fund_property_income", "fund_adjustment"):
			writer.writerow([key, doc.get(key)])
	if doc.get("group_test"):
		writer.writerow(["Audit workpaper", "Ref " + doc.group_audit])
		for member in doc.group_members:
			writer.writerow(["Group member", "Company " + member.entity])
		for field in ("eliminate_revenue", "eliminate_expenses", "audited_revenue", "audited_expenses"):
			writer.writerow([field, doc.get(field)])
	if doc.get("scope_reference"):
		writer.writerow(["Attribution workpaper", "Ref " + doc.scope_reference])
	writer.writerow(["Prepared by", doc.prepared_by])
	writer.writerow(["Reviewed by", doc.reviewed_by])
	writer.writerow(["Reviewed on", doc.reviewed_on])
	writer.writerow([])
	writer.writerow(["Line", "Amount (AED)"])
	for label, field in (
		("Revenue", "revenue"),
		("Expenses", "expenses"),
		("Accounting profit", "accounting_profit"),
		("Natural person business turnover", "business_turnover"),
		("Net interest expenditure", "net_interest"),
		("Adjusted EBITDA", "adjusted_ebitda"),
		("Interest disallowed", "interest_addback"),
		("Taxable profit", "taxable_profit"),
		("Verified available losses", "loss_available"),
		("Creditable foreign tax paid", "foreign_tax_paid"),
		("Source credit limits", "source_credit_cap"),
		("Loss relief utilised", "loss_relief"),
		("Tax credit utilised", "tax_credit"),
		("Tax payable", "tax_payable"),
		("Prior revenue declared", "prior_revenue"),
		("Free zone test revenue", "qfzp_total"),
		("Free zone non-qualifying test revenue", "qfzp_nonqualifying"),
		("Separately attributed taxable income", "qfzp_taxable"),
		("Qualifying revenue", "qualifying_revenue"),
		("Non-qualifying revenue", "non_qualifying_revenue"),
		("Unclassified revenue", "unclassified_revenue"),
		("De minimis limit", "de_minimis_limit"),
	):
		writer.writerow([label, doc.get(field)])
	writer.writerow([])
	if doc.get("credit_sources"):
		writer.writerow(["Source", "Evidence", "Net income", "Foreign tax", "Limit", "Claim"])
		for row in doc.credit_sources:
			writer.writerow(
				[
					"Source " + row.income_source,
					"Ref " + row.evidence,
					row.net_income,
					row.paid,
					row.credit_limit,
					row.claimed,
				]
			)
	writer.writerow(["Note", FTA_RETURN_NOTE])
	return writer.getvalue()


def _adjustments_csv(doc) -> str:
	writer = UnicodeWriter(quoting=csv.QUOTE_MINIMAL)
	writer.writerow(["Type", "Category", "Amount (AED)", "Notes"])
	for row in doc.adjustments or []:
		writer.writerow([row.adjustment_type, row.category, row.amount, row.notes or ""])
	return writer.getvalue()


def _related_party_csv(doc) -> str:
	writer = UnicodeWriter(quoting=csv.QUOTE_MINIMAL)
	writer.writerow(["DocType", "Name", "Date", "Party", "Amount (AED)"])
	if doc.get("group_test"):
		writer.writerow(
			["Note", "Retain separate related-party schedules under each member's access controls."]
		)
		return writer.getvalue()
	for row in list_related_party_invoices(doc.company, doc.period_start, doc.period_end):
		writer.writerow([row.doctype, row.name, row.posting_date, row.party, row.amount])
	writer.writerow([])
	writer.writerow(
		[
			"Note",
			"This is a related-party invoice listing for the documentation pack. TaxMate is not full transfer-pricing software.",
		]
	)
	return writer.getvalue()
