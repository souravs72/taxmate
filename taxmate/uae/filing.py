"""Common two-person review and evidence checks for VAT and CT returns."""

import json

import frappe
from frappe import _
from frappe.utils import getdate, now_datetime, today

_TRUSTED = object()
CT = "UAE CT Filing Log"
VAT = "UAE VAT 201 Filing Log"
SYSTEM = (
	"reviewed_by",
	"reviewed_on",
	"review_snapshot",
	"prepared_by",
	"generated_on",
	"filed_on",
	"filed_by",
)
EXCLUDE = set(SYSTEM) | {
	"correction_authorization",
	"deadline_status",
	"status",
	"authority_date",
	"authority_reference",
	"authority_receipt",
	"settlement_reference",
	"settlement_date",
	"notes",
}


def snapshot(doc):
	"""Persist reviewed business fields, excluding operational timestamps and child row IDs."""

	def values(d):
		out = {}
		for f in d.meta.fields:
			k = f.fieldname
			if k in EXCLUDE or f.fieldtype in (
				"Section Break",
				"Column Break",
				"Tab Break",
				"HTML",
				"Button",
			):
				continue
			v = d.get(k)
			if f.fieldtype == "Table":
				out[k] = [values(row) for row in v or []]
			elif f.fieldtype in ("Currency", "Float", "Percent", "Int", "Check"):
				out[k] = float(v or 0)
			else:
				out[k] = str(v or "")
		return out

	return json.dumps(values(doc), sort_keys=True, ensure_ascii=False)


def check_filing_role():
	from taxmate.setup.spa_roles import require_spa_role

	require_spa_role("owner", "accountant")


def check_action_company(doc):
	from taxmate.api.resource import assert_company_read
	from taxmate.utils.company import get_default_company

	if not doc.company or doc.company != get_default_company():
		frappe.throw(_("Switch to the filing company before continuing."), frappe.PermissionError)
	assert_company_read(doc.company)
	check_filing_access(doc)


def check_filing_access(doc):
	from taxmate.billing.entitlement import require_company_entitlement

	check_filing_role()
	frappe.has_permission("Company", "read", doc.company, throw=True)
	require_company_entitlement(doc.company)


def protect(doc):
	check_filing_role()
	old = doc.get_doc_before_save()
	frappe.has_permission("Company", "read", doc.company, throw=True)
	if doc.flags.pop("taxmate_action", None) is not _TRUSTED:
		for key in SYSTEM:
			doc.set(key, old.get(key) if old else None)
		if not old or snapshot(doc) != snapshot(old):
			for key in SYSTEM:
				doc.set(key, None)
	if old and old.docstatus == 1 and snapshot(old) != snapshot(doc):
		frappe.throw(_("Preserve the original filed worksheet."))
	if doc.docstatus == 0:
		doc.correction_authorization = None
	if doc.doctype == VAT and doc.docstatus == 0:
		doc.status = "Reviewed" if doc.reviewed_by else "Draft"
	if (
		old
		and old.docstatus == 1
		and old.settlement_reference
		and (
			doc.settlement_reference != old.settlement_reference
			or getdate(doc.settlement_date) != getdate(old.settlement_date)
		)
	):
		frappe.throw(_("Preserve the existing payment or refund evidence."))
	if doc.amended_from and doc.docstatus == 1 and not (doc.correction_reason or "").strip():
		frappe.throw(
			_("Explain the correction and record the external disclosure reference where applicable.")
		)
	if doc.settlement_reference and not doc.settlement_reference.strip():
		frappe.throw(_("Enter a payment or refund reference."))
	if bool(doc.settlement_date) != bool(doc.settlement_reference) or (
		doc.settlement_date and getdate(doc.settlement_date) > getdate(today())
	):
		frappe.throw(_("Record both a valid settlement date and reference."))


def prepare(doc):
	doc.flags.taxmate_action = _TRUSTED
	doc.settlement_date = doc.settlement_reference = None
	doc.prepared_by = frappe.session.user
	doc.reviewed_by = doc.reviewed_on = doc.review_snapshot = None
	doc.authority_receipt = doc.authority_date = doc.authority_reference = None


def verify(doc):
	old = frappe.get_doc(doc.doctype, doc.name)
	old.check_permission("read")
	if not old.prepared_by or not old.generated_on or snapshot(doc) != snapshot(old):
		frappe.throw(_("Generate and save the current worksheet before review."))
	if doc.doctype == CT:
		doc._refresh()
	else:
		doc._refresh_boxes_from_ledger()
	doc.generated_on = old.generated_on
	if snapshot(doc) != snapshot(old):
		before, after = json.loads(snapshot(old)), json.loads(snapshot(doc))
		changed = ", ".join(doc.meta.get_label(k) or k for k in before if before[k] != after[k])
		frappe.throw(_("Regenerate and review. Changed since preparation — {0}").format(changed))
	return old


def _locked_filing(doctype, name):
	"""Use transfer lock order. Never trust a mandate read before the lock wait."""
	from taxmate.setup.access import CA_FIELD, OWNER_FIELD, client_role
	from taxmate.utils.company import get_default_company

	company = get_default_company()
	if not company:
		raise frappe.PermissionError
	mandate = frappe.db.get_value("Company", company, [CA_FIELD, OWNER_FIELD], as_dict=True, for_update=True)
	user = frappe.session.user
	role = client_role(user)
	if role:
		field = {"owner": OWNER_FIELD, "accountant": CA_FIELD}.get(role)
		if not field or not mandate or mandate.get(field) != user:
			raise frappe.PermissionError
		if not frappe.db.get_value(
			"User Permission",
			{"user": user, "allow": "Company", "for_value": company, "apply_to_all_doctypes": 1},
			"name",
			for_update=True,
		):
			raise frappe.PermissionError
	if not frappe.db.get_value(doctype, {"name": name, "company": company}, "name", for_update=True):
		raise frappe.PermissionError
	return frappe.get_doc(doctype, name, for_update=True)


@frappe.whitelist(methods=["POST"])
def review(doctype: str, name: str, modified: str) -> str:
	check_filing_role()
	if doctype not in (CT, VAT):
		frappe.throw(_("Unsupported filing."))
	doc = _locked_filing(doctype, name)
	doc.check_permission("write")
	doc.check_permission("submit")
	check_action_company(doc)
	if doc.docstatus or doc.prepared_by == frappe.session.user or str(doc.modified) != modified:
		frappe.throw(_("An independent reviewer must approve the latest saved draft."))
	if doctype == CT and (not doc.ct_analysis or not (doc.eligibility_reference or "").strip()):
		frappe.throw(_("Review the tax adjustments and enter the supporting workpaper reference."))
	if doctype == VAT and (
		not doc.input_confirmed or not (doc.input_review or "").strip() or not doc.annual_method
	):
		frappe.throw(
			_("Review input VAT, reverse charge, recoveries and the annual adjustment before approval.")
		)
	verify(doc)
	doc.flags.taxmate_action = _TRUSTED
	if doctype == VAT:
		doc.status = "Reviewed"
	doc.reviewed_by = frappe.session.user
	doc.reviewed_on = now_datetime()
	doc.review_snapshot = snapshot(doc)
	doc.save()
	return doc.name


def is_accountant_pack(file) -> bool:
	"""Also detect worksheets attached before exports had a field marker."""
	return file.attached_to_field == "taxmate_accountant_pack" or (file.file_name or "").startswith(
		(
			"VAT201-boxes-",
			"VAT201-invoices-",
			"VAT201-customs-",
			"VAT201-worksheet-",
			"CT-worksheet-",
			"CT-adjustments-",
			"CT-related-parties-",
		)
	)


def confirm(doc):
	check_filing_access(doc)
	# Serialize overlapping submissions on this company, including two distinct draft names.
	frappe.db.get_value("Company", doc.company, "name", for_update=True)
	doc.authority_reference = (doc.authority_reference or "").strip()
	if getdate(doc.period_end) > getdate(today()):
		frappe.throw(_("The tax period has not ended."))
	old = verify(doc)
	if not old.reviewed_by or old.reviewed_by == old.prepared_by or old.review_snapshot != snapshot(doc):
		frappe.throw(_("Independent approval is required before recording an external filing."))
	if (
		not (doc.authority_reference or "").strip()
		or not doc.authority_date
		or not getdate(doc.period_end) <= getdate(doc.authority_date) <= getdate(today())
	):
		frappe.throw(_("Record the EmaraTax acknowledgement reference and actual filing date."))
	receipts = doc.authority_receipt and frappe.get_all(
		"File",
		filters={
			"file_url": doc.authority_receipt,
			"is_private": 1,
			"attached_to_doctype": doc.doctype,
			"attached_to_name": doc.name,
		},
		fields=["file_name", "attached_to_field"],
	)
	if not receipts or any(is_accountant_pack(file) for file in receipts):
		frappe.throw(_("Attach the private acknowledgement receipt to this filing."))
	if frappe.db.get_value(
		doc.doctype,
		{
			"company": doc.company,
			"authority_reference": doc.authority_reference,
			"docstatus": 1,
			"name": ["!=", doc.name],
		},
		"name",
		for_update=True,
	):
		frappe.throw(_("This acknowledgement has already been recorded."))


def holidays(company, start):
	from datetime import timedelta

	calendar = (
		frappe.db.get_value("Company", company, "default_holiday_list")
		if frappe.db.has_column("Company", "default_holiday_list")
		else None
	)
	calendar = frappe.conf.get("taxmate_uae_holiday_list") or calendar
	if not calendar:
		return set()
	return {
		getdate(row)
		for row in frappe.get_all(
			"Holiday",
			filters={
				"parent": calendar,
				"parenttype": "Holiday List",
				"weekly_off": 0,
				"holiday_date": ["between", [start, start + timedelta(days=60)]],
			},
			pluck="holiday_date",
		)
	}


def vat_deadline(period_end, company):
	from datetime import timedelta

	from taxmate.uae.calendar import working_date

	base = getdate(period_end) + timedelta(days=28)
	return working_date(base, 0, holidays(company, base))


@frappe.whitelist(methods=["POST"])
def act(doctype: str, name: str, modified: str, action: str) -> str:
	check_filing_role()
	if doctype not in (CT, VAT) or action not in ("generate", "confirm", "export"):
		frappe.throw(_("Unsupported filing action."))
	doc = _locked_filing(doctype, name)
	doc.check_permission("write")
	check_action_company(doc)
	if str(doc.modified) != modified or doc.docstatus:
		frappe.throw(_("Reload the latest saved draft before continuing."))
	if action == "export":
		doc.export_accountant_pack()
	elif action == "generate":
		doc.generate()
	else:
		doc.check_permission("submit")
		doc.submit()
	return doc.name


def check_correction(doc):
	original = frappe.get_doc(doc.doctype, doc.name)
	if not (original.correction_authorization or "").strip():
		frappe.throw(
			_(
				"Save the approved correction reference before cancellation. Internal cancellation does not correct an EmaraTax filing."
			)
		)
	doc.correction_authorization = original.correction_authorization


def check_ct_period(doc, method=None):
	"""Avoid changing income and expense balances behind a submitted CT return."""
	if (
		not doc.company
		or not doc.posting_date
		or doc.voucher_type == "Period Closing Voucher"
		or doc.is_opening == "Yes"
	):
		return
	if frappe.get_cached_value("Company", doc.company, "country") != "United Arab Emirates":
		return
	if frappe.get_cached_value("Account", doc.account, "root_type") not in ("Income", "Expense"):
		return
	from taxmate.uae_corporate_tax.utils.tax_group import conflict

	if conflict(doc.company, doc.posting_date, doc.posting_date, include_declarations=False, locking=False):
		frappe.throw(
			_(
				"This posting affects a filed Corporate Tax period. Review the correction with the tax manager."
			)
		)
