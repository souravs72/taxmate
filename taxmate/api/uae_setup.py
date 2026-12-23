"""Company-bound UAE onboarding. Drafts never change accounting records."""

import frappe
from frappe import _
from frappe.utils import now_datetime, validate_email_address

from taxmate.api.resource import assert_company_read, require_login
from taxmate.billing.entitlement import require_company_entitlement
from taxmate.setup.company_owner import is_app_provider
from taxmate.setup.spa_roles import spa_roles_of
from taxmate.uae.onboarding import COMPANY, CT, FIELDS, PROFILE, invalid_fields, missing_fields
from taxmate.utils.company import get_default_company

SETUP = "UAE Client Setup"
TAX = "UAE CT Settings"


def _deny():
	frappe.throw(
		_("Only the platform team, assigned accountant or primary owner can set up this company."),
		frappe.PermissionError,
	)


def _records(company, lock=False):
	require_login()
	if not company or company != get_default_company():
		_deny()
	assert_company_read(company)
	require_company_entitlement(company)
	doc = frappe.get_doc("Company", company, for_update=lock)
	doc.check_permission("write")
	if doc.country != "United Arab Emirates":
		_deny()
	if not is_app_provider():
		user = frappe.session.user
		roles = set(spa_roles_of(user))
		if not (
			(roles == {"owner"} and doc.get("custom_taxmate_owner") == user)
			or (roles == {"accountant"} and doc.get("taxmate_assigned_accountant") == user)
		):
			_deny()
	settings = frappe.get_doc(TAX, company, for_update=lock) if frappe.db.exists(TAX, company) else None
	if settings:
		settings.check_permission("read")
		if settings.company != company:
			_deny()
	record = frappe.get_doc(SETUP, company, for_update=lock) if frappe.db.exists(SETUP, company) else None
	if record and record.company != company:
		_deny()
	return doc, settings, record


def _source(doc, settings, record):
	values = {key: str(doc.get(key) or "") for key in COMPANY}
	values.update({key: str(settings.get(key) or "") if settings else "" for key in CT})
	values.update(frappe.parse_json(record.profile) if record and record.profile else {})
	return values


def _state(doc, settings, record):
	values = _source(doc, settings, record)
	draft = frappe.parse_json(record.draft) if record and record.draft else {}
	conflicts = [key for key, pair in draft.items() if values.get(key, "") not in pair]
	values.update({key: pair[1] for key, pair in draft.items() if key not in conflicts})
	return {
		"company": doc.name,
		"values": values,
		"conflicts": conflicts,
		"stage": record.stage if record else "Draft",
		"step": record.step if record else 0,
		"owner": doc.get("custom_taxmate_owner"),
		"accountant": doc.get("taxmate_assigned_accountant"),
		"revision": "|".join(str(row.modified) if row else "" for row in (doc, settings, record)),
	}


@frappe.whitelist(methods=["GET"])
def get_setup(company: str) -> dict:
	return _state(*_records(company))


@frappe.whitelist(methods=["POST"])
def save_setup(company: str, revision: str, changes: dict, step: int, complete: bool = False) -> dict:
	doc, settings, record = _records(company, lock=True)
	state = _state(doc, settings, record)
	if revision != state["revision"]:
		frappe.throw(_("Setup changed. Reload and review the latest values."), frappe.TimestampMismatchError)
	if not 0 <= step <= 4 or any(
		key not in FIELDS or not isinstance(v, str) or len(v) > 140 for key, v in changes.items()
	):
		frappe.throw(_("Invalid setup field or step."))
	values = state["values"]
	values.update({key: value.strip() for key, value in changes.items()})
	source = _source(doc, settings, record)
	updates = {
		key: [source.get(key, ""), value] for key, value in values.items() if value != source.get(key, "")
	}
	if not record:
		record = frappe.new_doc(SETUP)
		record.company = company
	if complete:
		if step != 4:
			frappe.throw(_("Review the setup before completing it."))
		errors = missing_fields(values) + invalid_fields(values)
		if errors:
			frappe.throw(_("Check the following fields: {0}").format(", ".join(dict.fromkeys(errors))))
		validate_email_address(values["email"], throw=True)
		for field, number in (("ct_status", "ct_trn"), ("vat_status", "tax_id")):
			if values[field] != "Registered" and (values.get(number) or source.get(number)):
				frappe.throw(
					_("Review an existing registration with your accountant before changing its status.")
				)
		if values["ct_status"] == "Registered":
			if not settings:
				settings = frappe.new_doc(TAX)
				settings.company = company
			if settings.is_new() or any(k in updates for k in CT):
				settings.update({k: values[k] or None for k in CT})
				settings.save()
		if any(k in updates for k in COMPANY):
			doc.update({key: values[key] or None for key in COMPANY if key in updates})
			doc.save()
		record.profile = frappe.as_json({k: values.get(k, "") for k in PROFILE})
		record.completed_by = frappe.session.user
		record.completed_on = now_datetime()
	record.draft = None if complete else frappe.as_json(updates)
	record.step = step
	record.stage = "Complete" if complete else "Draft"
	# This private DocType has no general client CRUD grants. _records checks the
	# active company, assignment and Company write grant under the same row lock.
	record.save(ignore_permissions=True)
	return _state(doc, settings, record)


@frappe.whitelist(methods=["GET"])
def filing_defaults(company: str) -> dict:
	"""Only reviewed dates for a new worksheet. Never return pending wizard edits."""
	_doc, settings, record = _records(company)
	if not record or not record.profile or not settings:
		return {}
	profile = frappe.parse_json(record.profile)
	if profile.get("ct_status") != "Registered":
		return {}
	start, end = profile.get("ct_period_start"), profile.get("ct_period_end")
	if (
		not start
		or not end
		or frappe.db.exists(
			"UAE CT Filing Log",
			{"company": company, "period_start": start, "period_end": end, "docstatus": ["!=", 2]},
		)
	):
		return {}
	return {"period_start": start, "period_end": end}
