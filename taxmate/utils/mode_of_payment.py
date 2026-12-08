"""Mode of Payment is shared. Its account rows are not.

ERPNext keeps one Mode of Payment and a child row per company. Frappe's
permission check loads every child row, so a row for another company refuses
the whole document and names that company. These helpers read and write only
the company the user is working in.

Callers: taxmate.api.accounts.resolve_payment_accounts,
taxmate.api.accounts.resolve_internal_transfer_accounts,
taxmate.api.resource.get/insert/save.
"""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import cint

from taxmate.utils.company import get_default_company

_MOP_TYPES = frozenset({"Cash", "Bank", "General"})


def _as_name(value: object, label: str) -> str:
	if not isinstance(value, str) or not value.strip():
		frappe.throw(_("{0} is required").format(label))
	return value.strip()


def bank_account_for_mode(company: str, mode_of_payment: str) -> dict:
	"""Default bank or cash account for this company only."""
	company = _as_name(company, _("Company"))
	mode_of_payment = _as_name(mode_of_payment, _("Mode of Payment"))
	_refuse_other_company_mode(mode_of_payment, company)
	account = frappe.db.get_value(
		"Mode of Payment Account",
		{"parent": mode_of_payment, "parenttype": "Mode of Payment", "company": company},
		"default_account",
	)
	if not account:
		frappe.throw(
			_("Set a default account for Mode of Payment {0} in company {1}.").format(mode_of_payment, company),
			title=_("Mode of Payment"),
		)
	_require_company_account(account, company)
	details = frappe.db.get_value("Account", account, ["account_currency", "account_type"], as_dict=True) or {}
	return {
		"account": account,
		"account_currency": details.get("account_currency"),
		"account_type": details.get("account_type"),
	}


def mode_of_payment_for_active_company(name: str) -> dict:
	"""Parent fields plus the account row for the active company."""
	name = _as_name(name, _("Mode of Payment"))
	if not frappe.has_permission("Mode of Payment", "read"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if not frappe.db.exists("Mode of Payment", name):
		frappe.throw(
			_("Document {0} {1} not found").format(_("Mode of Payment"), name),
			frappe.DoesNotExistError,
		)
	active = get_default_company()
	_refuse_other_company_mode(name, active)
	doc = frappe.get_doc("Mode of Payment", name)
	doc.accounts = [row for row in (doc.get("accounts") or []) if active and row.company == active]
	doc.check_permission("read")
	visible = doc
	copy = getattr(doc, "copy_with_fieldlevel_read_permissions", None)
	if callable(copy):
		visible = copy()
	return visible.as_dict()


def reject_foreign_mode_rows(doc: dict) -> dict:
	"""A new or edited mode may only name the active company's accounts."""
	active = get_default_company()
	if not active:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	for row in doc.get("accounts") or []:
		if not isinstance(row, dict):
			continue
		if row.get("company") != active:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		account = row.get("default_account")
		if account:
			_require_company_account(account, active)
	return doc


def preserve_other_company_accounts(doc, method=None) -> None:
	"""Put other companies' account rows back before the child table is written.

	``Document.save`` checks permissions before ``validate``. The check must see
	only this company's rows, or Frappe refuses the document and names the other
	company. This runs in validate, after that check, so those rows are not deleted.
	Desk saves by a System Manager send every company and are left as submitted.
	"""
	if getattr(doc, "doctype", None) != "Mode of Payment" or not doc.get("name"):
		return
	is_new = getattr(doc, "is_new", None)
	if callable(is_new) and is_new():
		return
	if not frappe.db.exists("Mode of Payment", doc.name):
		return
	from taxmate.utils.company import _unrestricted

	flags = getattr(doc, "flags", None)
	scoped = bool(flags and flags.get("taxmate_company_scoped_save")) or not _unrestricted()
	if not scoped:
		return
	active = get_default_company()
	if not active:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	incoming = list(doc.get("accounts") or [])
	for row in incoming:
		company = row.get("company")
		if company and company != active:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
	existing = frappe.get_all(
		"Mode of Payment Account",
		filters={"parent": doc.name, "parenttype": "Mode of Payment"},
		fields=["company", "default_account"],
	)
	doc.set("accounts", [])
	for row in existing:
		if row.company and row.company != active:
			doc.append("accounts", {"company": row.company, "default_account": row.default_account})
	for row in incoming:
		account = row.get("default_account")
		if row.get("company") == active and account:
			doc.append("accounts", {"company": active, "default_account": account})


def save_mode_of_payment(doc: dict) -> dict:
	"""Update type, enabled, and this company's account rows."""
	if not frappe.has_permission("Mode of Payment", "write"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	name = _as_name(doc.get("name"), _("Mode of Payment"))
	if not frappe.db.exists("Mode of Payment", name):
		frappe.throw(
			_("Document {0} {1} not found").format(_("Mode of Payment"), name),
			frappe.DoesNotExistError,
		)
	active = get_default_company()
	if not active:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	_refuse_other_company_mode(name, active)
	reject_foreign_mode_rows(doc)

	current = frappe.get_doc("Mode of Payment", name, for_update=True)
	if doc.get("type"):
		if doc.get("type") not in _MOP_TYPES:
			frappe.throw(_("Mode of Payment type is invalid"))
		current.type = doc.get("type")
	if "enabled" in doc:
		current.enabled = cint(doc.get("enabled"))
	current.set("accounts", [])
	for row in doc.get("accounts") or []:
		if isinstance(row, dict) and row.get("default_account"):
			current.append("accounts", {"company": active, "default_account": row.get("default_account")})
	# validate puts the other companies' rows back after the permission check.
	current.flags.taxmate_company_scoped_save = True
	current.save()
	return mode_of_payment_for_active_company(current.name)


def _refuse_other_company_mode(name: str, company: str | None) -> None:
	if not frappe.db.exists("Mode of Payment", name):
		return
	if not frappe.get_meta("Mode of Payment").has_field("custom_company"):
		return
	tagged = frappe.db.get_value("Mode of Payment", name, "custom_company")
	if tagged and tagged != company:
		frappe.throw(_("Not permitted"), frappe.PermissionError)


def _require_company_account(account: str, company: str) -> None:
	account_company = frappe.db.get_value("Account", account, "company")
	if account_company != company or not frappe.has_permission("Account", "read", account):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
