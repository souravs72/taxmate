"""The user's active company — what the header company switcher selects.

Every TaxMate screen, list, dashboard and new document works on ONE company at
a time. That company is resolved here, in this order:

1. ``taxmate_active_company`` — the user's choice in the header switcher. It is
   stored as a per-user DefaultValue under a TaxMate-only key, so it survives
   logout. (ERPNext's own ``company`` user default is a *session default*:
   ``clear_session_defaults`` wipes it on every logout, which is why the
   dashboard used to go blank after signing in again.)
2. Frappe's ``get_user_default("Company")`` — session default / global default,
   already filtered by the user's User Permissions.
3. The user's default Company User Permission, or the only one they have.

A stored choice the user can no longer open (permission removed, company
deleted) is ignored rather than trusted.
"""

from __future__ import annotations

import frappe
from frappe import _

ACTIVE_COMPANY_KEY = "taxmate_active_company"


def _permitted(user: str) -> list[str]:
	"""Company names from the user's User Permissions. Empty means none."""
	from frappe.core.doctype.user_permission.user_permission import get_user_permissions

	perms = get_user_permissions(user).get("Company") or []
	companies = list(dict.fromkeys(p.get("doc") for p in perms if p.get("doc")))
	if "TaxMate Manager" in frappe.get_roles(user) and len(companies) != 1:
		return []
	return companies


def _unrestricted(user: str | None = None) -> bool:
	"""Administrator and System Manager, matching taxmate.uae.permissions.

	``user`` defaults to the session. Desk company setup saves Mode of Payment
	without a user argument, and a required argument crashed that save.
	"""
	user = user or getattr(frappe.session, "user", None)
	if not user or user == "Guest":
		return False
	if user == "Administrator":
		return True
	return "System Manager" in frappe.get_roles(user)


def can_use_company(company: str | None, user: str | None = None) -> bool:
	user = user or frappe.session.user
	if not company or user == "Guest" or not frappe.db.exists("Company", company):
		return False
	if not _unrestricted(user) and company not in _permitted(user):
		return False
	return bool(frappe.has_permission("Company", "read", company, user=user))


def user_companies(user: str | None = None) -> list[str]:
	"""Every company this user may switch to, in company-name order."""
	user = user or frappe.session.user
	if user == "Guest":
		return []
	if _unrestricted(user):
		filters: dict = {}
	else:
		allowed = _permitted(user)
		if not allowed:
			return []
		filters = {"name": ["in", allowed]}
	names = frappe.get_all("Company", filters=filters, pluck="name", order_by="company_name asc")
	return [n for n in names if frappe.has_permission("Company", "read", n, user=user)]


def get_active_company(user: str | None = None) -> str | None:
	"""The switcher's stored choice, if it is still usable."""
	user = user or frappe.session.user
	stored = frappe.defaults.get_defaults_for(user).get(ACTIVE_COMPANY_KEY)
	if isinstance(stored, list | tuple):
		stored = stored[0] if stored else None
	return stored if can_use_company(stored, user) else None


def get_default_company(user: str | None = None) -> str | None:
	user = user or frappe.session.user
	active = get_active_company(user)
	if active:
		return active
	if user != "Administrator" and "TaxMate Manager" in frappe.get_roles(user):
		companies = _permitted(user)
		return companies[0] if companies else None

	company = frappe.defaults.get_user_default("Company", user=user)
	if company:
		return company

	from frappe.core.doctype.user_permission.user_permission import get_user_permissions

	perms = get_user_permissions(user).get("Company") or []
	for perm in perms:
		if perm.get("is_default"):
			return perm.get("doc")
	if len(perms) == 1:
		return perms[0].get("doc")
	return None


def set_active_company(company: str, user: str | None = None) -> str:
	"""Persist the switcher choice and align ERPNext's own default with it."""
	user = user or frappe.session.user
	if not can_use_company(company, user):
		frappe.throw(_("You do not have access to {0}").format(company), frappe.PermissionError)
	frappe.defaults.set_user_default(ACTIVE_COMPANY_KEY, company, user=user)
	# ERPNext server-side code (new documents, report filters, Desk) reads the
	# scrubbed ``company`` default. Keep it in step for this session.
	frappe.defaults.set_user_default("company", company, user=user)
	return company


def restore_active_company(login_manager=None) -> None:
	"""``on_session_creation``: re-apply the stored choice after logout cleared it."""
	user = getattr(login_manager, "user", None) or frappe.session.user
	if not user or user == "Guest":
		return
	active = get_active_company(user)
	if active and frappe.defaults.get_user_default("Company", user=user) != active:
		frappe.defaults.set_user_default("company", active, user=user)


OWNING_COMPANY_FIELDS = ("company", "representative_company", "custom_company", "pickup_company")


def owning_company_field(doctype: str) -> tuple[str, bool] | None:
	"""Link that ties a row to one company, and whether that link is mandatory.

	``company`` is ERPNext's field. ``representative_company`` owns a VAT Group.
	``custom_company`` tags a master: blank may be shared (Item) or forbidden
	(Address/Contact/Customer/Supplier). Callers: permissions + SPA search.
	"""
	if not doctype or doctype == "Company":
		return None
	if doctype == "Purchase Invoice":
		return "company", True
	if not frappe.db.exists("DocType", doctype):
		return None
	meta = frappe.get_meta(doctype)
	for name in OWNING_COMPANY_FIELDS:
		field = meta.get_field(name)
		if field and field.fieldtype == "Link" and field.options == "Company":
			return name, bool(field.reqd)
	return None


def soft_company_scoped(doctype: str) -> bool:
	"""True when untagged rows stay visible alongside the active company."""
	from taxmate.setup.company_fields import SOFT_CUSTOM_COMPANY

	return doctype in SOFT_CUSTOM_COMPANY


def strict_company_scoped(doctype: str) -> bool:
	from taxmate.setup.company_fields import STRICT_CUSTOM_COMPANY

	return doctype in STRICT_CUSTOM_COMPANY


def company_scoped(doctype: str) -> bool:
	"""True when SPA lists must follow the header company switcher."""
	if not doctype or doctype == "Company":
		return False
	owning = owning_company_field(doctype)
	if not owning:
		return False

	from taxmate.setup.company_fields import (
		OPTIONAL_COMPANY_SCOPED,
		SOFT_CUSTOM_COMPANY,
		STRICT_CUSTOM_COMPANY,
	)

	if doctype in STRICT_CUSTOM_COMPANY or doctype in SOFT_CUSTOM_COMPANY:
		return True
	if doctype in OPTIONAL_COMPANY_SCOPED:
		return True
	owning = owning_company_field(doctype)
	if owning and owning[1]:
		return True
	if not frappe.db.exists("DocType", doctype):
		return False
	meta = frappe.get_meta(doctype)
	field = meta.get_field("company")
	return bool(field and field.fieldtype == "Link" and field.options == "Company" and field.reqd)
