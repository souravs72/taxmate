"""Company tenancy for TaxMate documents.

Frappe v16 calls ``permission_query_conditions`` as
``method(user, doctype=doctype)`` (frappe/model/db_query.py). ``has_permission``
hooks receive ``doc``, ``ptype``, and ``user``.
"""

from __future__ import annotations

import frappe
from frappe.utils import cstr

from taxmate.setup.manager import OPERATIONS, manager_allows
from taxmate.uae.register_access import allowed


def get_permission_query_conditions(user=None, doctype=None):
	user = user or frappe.session.user
	if not allowed(doctype, "read", user):
		return "1=0"
	if not user or user == "Administrator":
		return ""
	if "System Manager" in frappe.get_roles(user):
		return ""
	if not doctype or not frappe.db.exists("DocType", doctype):
		return ""
	from taxmate.utils.company import owning_company_field

	field = owning_company_field(doctype)
	if not field:
		return ""
	fieldname, required = field
	companies = _user_companies(user)
	if companies is None:
		return ""
	if not companies:
		return "1=0"
	quoted = ", ".join(frappe.db.escape(name) for name in _companies_for_query(user, companies))
	column = f"`tab{doctype}`.`{fieldname}`"
	from taxmate.setup.company_fields import STRICT_CUSTOM_COMPANY

	if doctype == "UAE VAT Group":
		# The representative follows the switcher. Members can span assignments,
		# but Frappe denies the document if even one member is inaccessible.
		members = ", ".join(frappe.db.escape(name) for name in companies)
		return (
			f"{column} in ({quoted}) and not exists ("
			"select 1 from `tabUAE VAT Group Member` as member_row "
			"where member_row.parent = `tabUAE VAT Group`.name "
			"and member_row.parenttype = 'UAE VAT Group' "
			f"and (member_row.company is null or member_row.company not in ({members})))"
		)
	if required or doctype in STRICT_CUSTOM_COMPANY:
		return f"{column} in ({quoted})"
	# Optional link: this company's rows, plus rows that were never tagged.
	return f"({column} in ({quoted}) OR {column} IS NULL OR {column} = '')"


def _is_new_party_record(doc) -> bool:
	"""An unsaved Address/Contact. Saved untagged rows keep the strict denial."""
	if getattr(doc, "doctype", None) not in ("Address", "Contact"):
		return False
	is_new = getattr(doc, "is_new", None)
	return bool(callable(is_new) and is_new())


def has_permission(doc=None, ptype=None, user=None, debug=False):
	if not doc:
		return True
	if not allowed(getattr(doc, "doctype", None), ptype, user):
		return False
	user = user or frappe.session.user
	roles = frappe.get_roles(user)
	doctype = getattr(doc, "doctype", None)
	if doctype in OPERATIONS and ptype == "submit" and "TaxMate Accounts User" in roles:
		if not {"TaxMate Owner", "TaxMate Accountant"}.intersection(roles):
			return False
	if "TaxMate Manager" in roles and user != "Administrator":
		if doctype == "Company" and getattr(doc, "name", None) not in (_user_companies(user) or []):
			return False
		if ptype == "write" and getattr(doc, "_action", None) == "update_after_submit":
			return False
		if ptype == "submit" or doctype in OPERATIONS:
			if not manager_allows(doctype, ptype):
				return False
			companies = set(_user_companies(user) or [])
			if len(companies) != 1 or _document_company(doc) not in companies:
				return False
		if ptype in ("cancel", "amend", "delete", "share"):
			return False
	if not user or user == "Administrator" or "System Manager" in roles:
		return True
	company = _document_company(doc)
	if not company and _is_new_party_record(doc):
		# ERPNext's create_primary_address / create_primary_contact insert before
		# validate stamps custom_company. Every link must resolve to one company:
		# a record linking another tenant's party is refused, not claimed.
		from taxmate.uae.validation import companies_from_links

		linked = set(companies_from_links(doc))
		if len(linked) == 1 and None not in linked:
			company = linked.pop()
	if not company:
		from taxmate.setup.company_fields import STRICT_CUSTOM_COMPANY

		doctype = getattr(doc, "doctype", None)
		if doctype in ("Customer", "Supplier"):
			is_new = getattr(doc, "is_new", None)
			if callable(is_new) and is_new():
				return bool(_user_companies(user))
		if doctype in STRICT_CUSTOM_COMPANY:
			return False
		return True
	companies = _user_companies(user)
	if companies is None:
		return True
	if cstr(company) in _companies_for_query(user, companies):
		return True

	# If reading/selecting a Customer/Supplier that has transactions in the user's company:
	doctype = getattr(doc, "doctype", None)
	if doctype in ("Customer", "Supplier") and ptype in ("read", "select", None):
		party_name = getattr(doc, "name", None)
		if party_name:
			voucher_dt = "Sales Invoice" if doctype == "Customer" else "Purchase Invoice"
			party_fld = "customer" if doctype == "Customer" else "supplier"
			if frappe.db.exists(voucher_dt, {party_fld: party_name, "company": ["in", companies]}):
				return True
			sec_dt = "Delivery Note" if doctype == "Customer" else "Purchase Receipt"
			if frappe.db.exists(sec_dt, {party_fld: party_name, "company": ["in", companies]}):
				return True
			order_dt = "Sales Order" if doctype == "Customer" else "Purchase Order"
			if frappe.db.exists(order_dt, {party_fld: party_name, "company": ["in", companies]}):
				return True

	return False


def _user_companies(user: str) -> list[str] | None:
	"""Companies from User Permission. ``None`` is only the Admin / System Manager bypass."""
	if not frappe.db.exists("DocType", "User Permission"):
		return None
	values = frappe.get_all(
		"User Permission",
		filters={"user": user, "allow": "Company"},
		pluck="for_value",
	)
	# No rows means no company. Administrator and System Manager never reach
	# this; they return earlier. An empty list must not fall open to every company.
	companies = list(dict.fromkeys(cstr(v) for v in values if v))
	if "TaxMate Manager" in frappe.get_roles(user) and len(companies) != 1:
		return []
	return companies


def _companies_for_query(user: str, companies: list[str]) -> list[str]:
	"""The company the user is in, when that company is one they may open.

	User Permission is the ceiling (an accountant may hold several). The header
	switcher is the company they are working in, so lists, reports and document
	reads follow that one company. With no usable choice, the ceiling stands.
	"""
	from taxmate.utils.company import get_default_company

	active = get_default_company(user)
	if active and active in companies:
		return [active]
	return companies


def _document_company(doc) -> str | None:
	getter = doc.get if hasattr(doc, "get") else None
	if getter is None:
		return None
	for key in ("company", "representative_company", "custom_company", "pickup_company"):
		value = getter(key)
		if value:
			return cstr(value)
	return None
