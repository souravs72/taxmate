"""Company tenancy for TaxMate documents.

Frappe v16 calls ``permission_query_conditions`` as
``method(user, doctype=doctype)`` (frappe/model/db_query.py). ``has_permission``
hooks receive ``doc``, ``ptype``, and ``user``.
"""

from __future__ import annotations

from contextvars import ContextVar

import frappe
from frappe.utils import cstr

from taxmate.setup.access import client_role, company_grants
from taxmate.setup.access_rules import PROVIDER_ONLY, REFERENCE, permits
from taxmate.setup.company_owner import is_app_provider

# Only the server-side CT consolidation may check a second company's settings.
# Document and list access elsewhere stay scoped to the active company.
_ct_member_setting = ContextVar("ct_member_setting", default=None)


def check_member_settings_read(doc):
	token = _ct_member_setting.set(doc)
	try:
		doc.check_permission("read")
	finally:
		_ct_member_setting.reset(token)


def _ct_members_accessible(doc, companies: list[str]) -> bool:
	"""A parent-company grant alone cannot disclose a transferred entity's snapshot."""
	if any(row.entity not in companies for row in doc.get("group_members") or []):
		return False
	if doc.is_new():
		return True
	stored = frappe.get_all(
		"UAE CT Member Snapshot",
		filters={"parenttype": "UAE CT Filing Log", "parent": doc.name},
		pluck="entity",
	)
	return all(entity in companies for entity in stored)


def _vat_scope(doctype: str, companies: list[str]) -> str:
	"""The active representative alone cannot authorize a consolidated return."""
	allowed = ", ".join(frappe.db.escape(name) for name in companies)
	group = "`tabUAE VAT Group`.`name`"
	if doctype == "UAE VAT 201 Filing Log":
		group = "`tabUAE VAT 201 Filing Log`.`vat_group`"
	membership = f"m.parent = {group} and m.parenttype = 'UAE VAT Group'"
	condition = (
		f"exists (select 1 from `tabUAE VAT Group Member` m where {membership}) "
		f"and not exists (select 1 from `tabUAE VAT Group Member` m where {membership} "
		f"and (m.company is null or m.company not in ({allowed})))"
	)
	if doctype == "UAE VAT 201 Filing Log":
		return f"({group} is null or {group} = '' or ({condition}))"
	return condition


def _vat_members_accessible(doc, companies: list[str]) -> bool:
	"""Check persisted rows too, even when an edit removes a transferred member."""
	if doc.doctype == "UAE VAT Group":
		if any(row.company not in companies for row in doc.get("members") or []):
			return False
		if doc.is_new():
			return True
		group = doc.name
	else:
		group = doc.get("vat_group")
		if not doc.is_new():
			saved = frappe.db.get_value(doc.doctype, doc.name, "vat_group")
			if saved and saved != group:
				return False
		if not group:
			return True
	members = frappe.get_all(
		"UAE VAT Group Member", filters={"parent": group, "parenttype": "UAE VAT Group"}, pluck="company"
	)
	return bool(members) and all(member in companies for member in members)


def get_permission_query_conditions(user=None, doctype=None):
	user = user or frappe.session.user
	if not user or user == "Administrator":
		return ""
	if is_app_provider(user):
		return ""
	role = client_role(user)
	if doctype in PROVIDER_ONLY or (role and not permits(role, doctype, "read")):
		return "1=0"
	if role and doctype in ("Flow Session", "Flow Run", "Flow Agent Memory", "Prepared Report"):
		return "1=0"
	if doctype == "Company" and role:
		names = company_grants(user)
		if not names:
			return "1=0"
		return "`tabCompany`.`name` in (" + ", ".join(frappe.db.escape(n) for n in names) + ")"
	if not doctype or not frappe.db.exists("DocType", doctype):
		return ""
	from taxmate.utils.company import owning_company_field

	field = owning_company_field(doctype)
	if not field:
		return ""
	fieldname, required = field
	companies = _user_companies(user)
	if not companies:
		return "1=0"
	selected = _companies_for_query(user, companies)
	if not selected:
		return "1=0"
	quoted = ", ".join(frappe.db.escape(name) for name in selected)
	column = f"`tab{doctype}`.`{fieldname}`"
	from taxmate.setup.company_fields import SOFT_CUSTOM_COMPANY, STRICT_CUSTOM_COMPANY

	if doctype == "UAE CT Filing Log":
		allowed = ", ".join(frappe.db.escape(name) for name in companies)
		return (
			f"{column} in ({quoted}) and not exists (select 1 from `tabUAE CT Member Snapshot` m "
			"where m.parenttype = 'UAE CT Filing Log' and m.parent = `tabUAE CT Filing Log`.`name` "
			f"and (m.entity is null or m.entity not in ({allowed})))"
		)
	if doctype in ("UAE VAT Group", "UAE VAT 201 Filing Log"):
		return f"{column} in ({quoted}) and ({_vat_scope(doctype, companies)})"
	if required or doctype in STRICT_CUSTOM_COMPANY or (role and doctype not in SOFT_CUSTOM_COMPANY):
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
	user = user or frappe.session.user
	if not user or is_app_provider(user):
		return True
	doctype = getattr(doc, "doctype", None)
	role = client_role(user)
	if doctype in PROVIDER_ONLY:
		return False
	if role == "conflict":
		return False
	if role and doctype == "UAE E-Invoice Log":
		if ptype in ("create", "delete", "submit", "cancel", "amend", "rename"):
			return False
		if ptype == "write" and role not in ("accountant", "owner"):
			return False
	if role and doctype == "File" and ptype in ("read", "select", None):
		from taxmate.setup.channels import may_download

		return may_download(doc, user)
	if role and doctype in ("Flow Session", "Flow Run"):
		from taxmate.setup.channels import flow_document

		return flow_document(doc, user)
	if role and doctype in ("Flow Agent Memory", "Prepared Report"):
		return False
	if role and doctype == "Company":
		return doc.name in company_grants(user) and (
			ptype in ("read", "select", None)
			or (
				role in ("owner", "accountant")
				and ptype == "write"
				and doc.name in _companies_for_query(user, [doc.name])
			)
		)
	company = _document_company(doc)
	if role and (
		company
		or doctype in REFERENCE
		or not permits(role, doctype, "read")
		or doctype
		in (
			"Customer",
			"Supplier",
			"Item",
			"Address",
			"Contact",
			"User Permission",
			"Role",
			"Workflow",
			"Custom DocPerm",
		)
	):
		if not permits(role, doctype, ptype, getattr(doc, "docstatus", 0) == 1 and ptype != "submit"):
			return False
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
				return bool(_companies_for_query(user, _user_companies(user)))
		if doctype in STRICT_CUSTOM_COMPANY:
			return False
		if role and doctype:
			from taxmate.utils.company import owning_company_field, soft_company_scoped

			if owning_company_field(doctype):
				if not _companies_for_query(user, _user_companies(user)):
					return False
				if callable(getattr(doc, "is_new", None)) and doc.is_new():
					return permits(role, doctype, ptype)
				return soft_company_scoped(doctype) and ptype in ("read", "select", None)
		return True
	companies = _user_companies(user)
	if (
		ptype == "read"
		and getattr(doc, "doctype", None) == "UAE CT Settings"
		and doc is _ct_member_setting.get()
		and company in companies
	):
		return True
	if cstr(company) in _companies_for_query(user, companies):
		if doctype == "UAE CT Filing Log":
			return _ct_members_accessible(doc, companies)
		if doctype in ("UAE VAT Group", "UAE VAT 201 Filing Log"):
			return _vat_members_accessible(doc, companies)
		return True

	return False


def _user_companies(user: str) -> list[str]:
	return company_grants(user)


def _companies_for_query(user: str, companies: list[str]) -> list[str]:
	"""A stale or missing switcher selection never expands to a full portfolio."""
	from taxmate.utils.company import get_default_company

	active = get_default_company(user)
	return [active] if active and active in companies else []


def _document_company(doc) -> str | None:
	getter = doc.get if hasattr(doc, "get") else None
	if getter is None:
		return None
	for key in ("company", "representative_company", "custom_company", "pickup_company"):
		value = getter(key)
		if value:
			return cstr(value)
	return None
