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

from taxmate.utils.company import get_default_company


def bank_account_for_mode(company: str, mode_of_payment: str) -> dict:
	"""Default bank or cash account for this company only."""
	if not mode_of_payment or not isinstance(mode_of_payment, str):
		frappe.throw(_("Mode of Payment is required"))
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


def save_mode_of_payment(doc: dict) -> dict:
	"""Update the shared mode without dropping other companies' account rows."""
	if not frappe.has_permission("Mode of Payment", "write"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	name = doc.get("name")
	if not name or not frappe.db.exists("Mode of Payment", name):
		frappe.throw(
			_("Document {0} {1} not found").format(_("Mode of Payment"), name or ""),
			frappe.DoesNotExistError,
		)
	active = get_default_company()
	if not active:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	_refuse_other_company_mode(name, active)
	reject_foreign_mode_rows(doc)

	current = frappe.get_doc("Mode of Payment", name)
	kept = [row for row in (current.get("accounts") or []) if row.company and row.company != active]
	updates = {
		key: value
		for key, value in doc.items()
		if key not in {"doctype", "name", "accounts", "custom_company"}
	}
	current.update(updates)
	current.set("accounts", [])
	for row in kept:
		current.append("accounts", {"company": row.company, "default_account": row.default_account})
	for row in doc.get("accounts") or []:
		if isinstance(row, dict) and row.get("company") and row.get("default_account"):
			current.append(
				"accounts",
				{"company": row.get("company"), "default_account": row.get("default_account")},
			)
	# The reattached rows belong to other companies. The permission walk would
	# refuse them and name those companies. The checks above already limited
	# the caller's own rows.
	current.save(ignore_permissions=True)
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
