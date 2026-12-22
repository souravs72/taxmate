"""FTA record-keeping: do not hard-delete submitted or cancelled filings (5+ years)."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import cint

SUBMITTED_RETAINED_DOCTYPES = (
	"UAE VAT 201 Filing Log",
	"UAE CT Filing Log",
	"UAE CT Exemption Review",
	"UAE ESR Filing",
	"UAE Excise Filing Log",
	"UAE Customs Declaration",
	"UAE Bad Debt Relief",
	"UAE Capital Goods Adjustment",
	"UAE VAT Group",
	"UAE FTA Audit Pack",
)


def on_trash(doc, method=None):
	"""Hook: block delete of a submitted or cancelled statutory record."""
	if doc.doctype not in SUBMITTED_RETAINED_DOCTYPES:
		return
	if cint(doc.docstatus) == 0:
		return
	from taxmate.uae_e_invoicing.utils.mandate import get_retention_years

	frappe.throw(
		_(
			"Do not delete {0} {1} after it has been submitted. Keep filed records for at least {2} years. "
			"Cancel and amend if you need a correction — TaxMate does not e-file."
		).format(
			doc.doctype,
			doc.name,
			max(
				7 if doc.doctype in ("UAE CT Filing Log", "UAE CT Exemption Review") else 5,
				get_retention_years(),
			),
		),
		title=_("Statutory Retention"),
	)


def protect_filing_evidence(doc, method=None):
	"""Keep filed evidence private and attached to its original return."""
	old = doc if method == "on_trash" else doc.get_doc_before_save()
	if (
		not old
		or old.attached_to_doctype
		not in (
			"UAE CT Filing Log",
			"UAE CT Exemption Review",
			"UAE VAT 201 Filing Log",
			"UAE Bad Debt Relief",
			"UAE E-Invoice Log",
		)
		or not old.attached_to_name
	):
		return
	if method != "on_trash" and all(
		doc.get(k) == old.get(k)
		for k in ("file_url", "is_private", "attached_to_name", "attached_to_doctype", "content_hash")
	):
		return
	if old.attached_to_doctype == "UAE E-Invoice Log" or frappe.db.get_value(
		old.attached_to_doctype, old.attached_to_name, "docstatus"
	) in (1, 2):
		frappe.throw(_("Retain the original filing evidence with this statutory record."))
