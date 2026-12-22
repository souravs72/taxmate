"""Allowlisted CRUD over ``frappe.client``."""

from __future__ import annotations

from functools import lru_cache
from typing import Any

import frappe
from frappe import _
from frappe.client import delete as client_delete
from frappe.client import get as client_get
from frappe.client import get_count as client_get_count
from frappe.client import get_list as client_get_list
from frappe.client import insert as client_insert
from frappe.client import save as client_save
from frappe.utils import cint, cstr

from taxmate.billing.entitlement import require_company_entitlement
from taxmate.search import DENIED_SEARCH_DOCTYPES
from taxmate.utils.company import (
	can_use_company,
	company_scoped,
	get_default_company,
	owning_company_field,
	set_active_company,
	soft_company_scoped,
	strict_company_scoped,
)


@lru_cache(maxsize=256)
def is_allowed_doctype(doctype: str) -> bool:
	if not doctype or doctype in DENIED_SEARCH_DOCTYPES:
		return False
	if not frappe.db.exists("DocType", doctype):
		return False
	# Child tables are not in Desk search; listing them skips parent row permissions.
	if frappe.get_meta(doctype).istable:
		return False
	from taxmate.api import catalog_doctypes

	return doctype in catalog_doctypes()


def assert_allowed_doctype(doctype: str) -> None:
	from taxmate.uae.register_access import require_register

	require_register(doctype)
	if not is_allowed_doctype(doctype):
		frappe.throw(
			_("DocType {0} is not part of the TaxMate accounts API").format(doctype),
			frappe.PermissionError,
		)


def assert_company_read(company: str | None) -> None:
	if not company:
		return
	if not can_use_company(company):
		frappe.throw(_("Not permitted"), frappe.PermissionError)


def _refuse_outside_active_company(doctype: str, name: str | None = None, doc: dict | None = None) -> None:
	"""The header company is the only company a read or write may touch.

	Lists already filter. Opening or saving by name must do the same, including
	for a System Manager, who would otherwise pass Frappe's own permission check.
	A blank company on a strict master is not this company's document.
	"""
	if not doctype or doctype == "Company" or not frappe.db.exists("DocType", doctype):
		return
	field = owning_company_field(doctype)
	if not field:
		return
	active = get_default_company()
	if not active:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	fieldname, required = field
	from taxmate.setup.company_fields import STRICT_CUSTOM_COMPANY

	strict = required or doctype in STRICT_CUSTOM_COMPANY
	if doc is not None and fieldname in doc:
		incoming = doc.get(fieldname)
		if incoming and str(incoming) != active:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
	if not isinstance(name, str) or not name or not frappe.db.exists(doctype, name):
		return
	stored = frappe.db.get_value(doctype, name, fieldname)
	if stored and str(stored) != active:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if strict and not stored:
		frappe.throw(_("Not permitted"), frappe.PermissionError)


def require_login() -> None:
	if frappe.session.user == "Guest":
		frappe.throw(_("Login required"), frappe.AuthenticationError)


def _parse(value):
	if isinstance(value, str):
		return frappe.parse_json(value)
	return value


def _names_company(row) -> bool:
	"""Does one filter row (``[field, op, value]`` or ``[doctype, field, op, value]``) set company?"""
	if not isinstance(row, list | tuple) or not row:
		return False
	field = row[1] if len(row) >= 4 else row[0]
	return field == "company"


def _row_company_clause(row):
	"""``(operator, value)`` when a filter row constrains ``company``."""
	if not isinstance(row, list | tuple):
		return None
	if len(row) >= 4 and row[1] == "company":
		return row[2], row[3]
	if len(row) >= 3 and row[0] == "company":
		return row[1], row[2]
	return None


def _pinned_companies(parsed) -> list[str]:
	"""Company names a filter pins with ``=`` or ``in``."""
	names: list[str] = []
	if isinstance(parsed, dict) and "company" in parsed:
		value = parsed["company"]
		if isinstance(value, str):
			names.append(value)
		elif isinstance(value, list | tuple) and value:
			op = value[0]
			if op in ("=", "==") and len(value) > 1 and isinstance(value[1], str):
				names.append(value[1])
			elif op == "in" and len(value) > 1 and isinstance(value[1], list | tuple):
				names.extend(str(name) for name in value[1] if name)
	elif isinstance(parsed, list | tuple):
		for row in parsed:
			clause = _row_company_clause(row)
			if not clause:
				continue
			op, value = clause
			if op in ("=", "==") and isinstance(value, str):
				names.append(value)
			elif op == "in" and isinstance(value, list | tuple):
				names.extend(str(name) for name in value if name)
	return names


def assert_company_filters(filters=None, or_filters=None) -> None:
	"""Reject a company a caller names but cannot read.

	Link search and list screens pass their own company. That value has to be
	one ``can_use_company`` allows. Frappe still applies User Permissions on
	the query; this fails the request instead of returning another company's rows.
	"""
	for name in _pinned_companies(_parse(filters)) + _pinned_companies(_parse(or_filters)):
		if not can_use_company(name):
			frappe.throw(_("You do not have access to {0}").format(name), frappe.PermissionError)


def scope_to_active_company(doctype: str, filters=None, or_filters=None):
	"""Return ``(filters, or_filters)`` pinned to the header company.

	Strict masters (Address, Contact, Customer, Supplier, vouchers): equality.
	Soft masters (Item, Brand, …): active company or untagged.
	"""
	assert_company_filters(filters, or_filters)
	if not company_scoped(doctype):
		return filters, or_filters
	company = get_default_company()
	# A filter may name only the company in the header. Being allowed to switch
	# to another company is not permission to read it while this one is active.
	pinned = _pinned_companies(_parse(filters)) + _pinned_companies(_parse(or_filters))
	if company and pinned and any(name != company for name in pinned):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	parsed_or = _parse(or_filters)
	if _pinned_companies(parsed_or):
		return filters, or_filters
	if not company:
		return filters, or_filters
	owning = owning_company_field(doctype)
	if not owning:
		return filters, or_filters
	company_field = owning[0]
	parsed = _parse(filters)
	if _pinned_companies(parsed):
		return filters, or_filters

	# Soft masters / optional company Links keep untagged rows.
	# Strict masters (Address, Contact, Customer, Supplier) always equality-filter.
	use_soft = (
		soft_company_scoped(doctype) or (owning is not None and not owning[1])
	) and not strict_company_scoped(doctype)
	if use_soft:
		soft_or = [
			[company_field, "=", company],
			[company_field, "in", [""]],
			[company_field, "is", "not set"],
		]
		if parsed_or:
			# One or_filters slot — fall back to active+blank via ``in``.
			clause = [company_field, "in", [company, ""]]
			if not parsed:
				return [clause], or_filters
			if isinstance(parsed, dict):
				return {**parsed, company_field: ["in", [company, ""]]}, or_filters
			if isinstance(parsed, list | tuple):
				return [*parsed, clause], or_filters
			return filters, or_filters
		return filters, soft_or

	clause = [company_field, "=", company]
	if not parsed:
		return [clause], or_filters
	if isinstance(parsed, dict):
		return {**parsed, company_field: company}, or_filters
	if isinstance(parsed, list | tuple):
		return [*parsed, clause], or_filters
	return filters, or_filters


def _as_data(value):
	"""Unwrap a Document into a plain dict for the JSON response.

	``callable(getattr(...))``, not ``hasattr``: frappe._dict sets
	``__getattr__ = dict.get`` (frappe/types/frappedict.py:22), so hasattr is
	True for every key name and ``value.as_dict()`` would raise TypeError on a
	plain _dict.
	"""
	if callable(getattr(value, "as_dict", None)):
		return value.as_dict()
	return value


def _require_doc(doc):
	doc = _parse(doc)
	if not doc or not doc.get("doctype"):
		frappe.throw(_("doctype is required"))
	assert_allowed_doctype(doc["doctype"])
	return doc


def _permission_aware_count(doctype, filters=None, or_filters=None) -> int:
	rows = frappe.get_list(
		doctype,
		filters=filters,
		or_filters=or_filters,
		fields=[{"COUNT": "*", "as": "total"}],
		limit=1,
	)
	return cint(rows[0].total) if rows else 0


# GET requests serialize arrays and filter objects as JSON strings.
Filters = str | dict | list | tuple | None


@frappe.whitelist(methods=["GET", "POST"])
def get_list(
	doctype: str,
	fields: str | list | tuple | None = None,
	filters: Filters = None,
	order_by: str | None = None,
	limit_start: int | None = None,
	limit_page_length: int = 20,
	or_filters: Filters = None,
	parent: str | None = None,
	group_by: str | None = None,
):
	require_login()
	require_company_entitlement()
	assert_allowed_doctype(doctype)
	filters, or_filters = scope_to_active_company(doctype, filters, or_filters)
	return client_get_list(
		doctype,
		fields=fields,
		filters=filters,
		order_by=order_by,
		limit_start=limit_start,
		limit_page_length=limit_page_length,
		or_filters=or_filters,
		parent=parent,
		group_by=group_by,
	)


@frappe.whitelist(methods=["GET", "POST"])
def get_count(doctype: str, filters: Filters = None, or_filters: Filters = None):
	require_login()
	require_company_entitlement()
	assert_allowed_doctype(doctype)
	filters, or_filters = scope_to_active_company(doctype, filters, or_filters)
	or_filters = _parse(or_filters)
	if or_filters:
		return _permission_aware_count(doctype, filters=_parse(filters), or_filters=or_filters)
	return client_get_count(doctype, filters=filters)


@frappe.whitelist(methods=["GET", "POST"])
def group_by_count(doctype: str, current_filters: Filters = None, field: str = "status"):
	require_login()
	require_company_entitlement()
	assert_allowed_doctype(doctype)
	from frappe.desk.listview import get_group_by_count as desk_group_by_count

	current_filters, _ = scope_to_active_company(doctype, current_filters)
	current_filters = current_filters or []
	if not isinstance(current_filters, str):
		current_filters = frappe.as_json(current_filters)
	return desk_group_by_count(doctype, current_filters, field)


def _adopt_active_company_for_doc(doctype: str, name: str | None) -> str | None:
	"""Switch the header company when a deep-linked document belongs elsewhere.

	Lists stay scoped to the active company. Opening one document the user may
	read (User Permission) moves the switcher to that document's company so
	controller ``has_permission`` and the SPA header agree.
	"""
	if not name:
		return None
	field = owning_company_field(doctype)
	if not field:
		return None
	company = frappe.db.get_value(doctype, name, field[0])
	if not company:
		return None
	active = get_default_company()
	if str(company) == str(active or ""):
		return None
	if not can_use_company(company):
		return None
	set_active_company(company)
	# resource.get is a GET: Frappe rolls back GET requests unless asked to commit
	# (frappe/app.py after_request), which would undo the switch and make the SPA
	# reload forever. Persist it explicitly.
	frappe.local.flags.commit = True
	return company


@frappe.whitelist(methods=["GET", "POST"])
def get(doctype: str, name: str | int | None = None, filters: Filters = None, parent: str | None = None):
	require_login()
	require_company_entitlement()
	assert_allowed_doctype(doctype)
	_adopt_active_company_for_doc(doctype, name)
	if isinstance(name, str) and name:
		_refuse_outside_active_company(doctype, name)
	if doctype == "UAE VAT Group" and name:
		# Avoid exposing another tenant's name in a child-row permission message.
		if not frappe.get_list(doctype, filters={"name": name}, pluck="name", limit=1):
			frappe.throw(_("Not permitted"), frappe.PermissionError)
	if doctype == "Mode of Payment" and name:
		from taxmate.utils.mode_of_payment import mode_of_payment_for_active_company

		return mode_of_payment_for_active_company(name)
	result = client_get(doctype, name=name, filters=filters, parent=parent)
	if doctype == "UAE CT Filing Log" and result and result.get("docstatus") == 0:
		from taxmate.uae_corporate_tax.doctype.uae_ct_filing_log.uae_ct_filing_log import (
			registration_for_period,
		)

		current = registration_for_period(result["company"], result["period_start"], result["period_end"])
		if result.get("company_trn") != current:
			result["company_trn"] = ""
	return result


def _apply_tax_template_rows(doc: dict) -> dict:
	"""Copy Purchase/Sales tax rows from the template before insert or save.

	Desk does this in the form controller when ``taxes_and_charges`` changes.
	ERPNext repeats it on validate only when Accounts Settings
	``add_taxes_from_taxes_and_charges_template`` is enabled. The SPA sends the
	template name and previews VAT from it; without these rows
	``calculate_taxes_and_totals`` stores a zero tax.
	"""
	doctype = doc.get("doctype")
	template = doc.get("taxes_and_charges")
	if not doctype or not template or doc.get("taxes") or cint(doc.get("is_pos")):
		return doc

	meta = frappe.get_meta(doctype)
	field = meta.get_field("taxes_and_charges")
	if not field or not field.options or not meta.get_field("taxes"):
		return doc
	# Validate already appends the template, then item-tax rows, when this is on.
	if cint(frappe.db.get_single_value("Accounts Settings", "add_taxes_from_taxes_and_charges_template")):
		return doc

	from erpnext.controllers.accounts_controller import get_taxes_and_charges

	rows = get_taxes_and_charges(field.options, template) or []
	cost_center = doc.get("cost_center")
	if cost_center:
		for row in rows:
			if isinstance(row, dict) and not row.get("cost_center"):
				row["cost_center"] = cost_center
	doc["taxes"] = rows

	# Same second step as TaxService.set_taxes_and_charges. Rows are already
	# on the doc, so validate will not run that step itself.
	if rows and cint(frappe.db.get_single_value("Accounts Settings", "add_taxes_from_item_tax_template")):
		staged = frappe.get_doc(doc)
		_append_item_tax_rows(staged)
		from frappe.model import child_table_fields, default_fields

		cleaned: list[dict] = []
		for tax in staged.get("taxes") or []:
			row = tax.as_dict()
			for fieldname in (*default_fields, *child_table_fields):
				row.pop(fieldname, None)
			cleaned.append(row)
		doc["taxes"] = cleaned
	return doc


def _append_item_tax_rows(doc) -> None:
	"""Add tax rows from item templates using whichever ERPNext this bench has.

	Version 16 keeps the method on TaxService. Older benches keep it on the
	document. ``add_taxes_from_item_template`` is a different per-item helper
	and is not a substitute.
	"""
	try:
		from erpnext.accounts.services.taxes import TaxService
	except ImportError:
		TaxService = None
	if TaxService is not None and hasattr(TaxService, "append_taxes_from_item_tax_template"):
		TaxService(doc).append_taxes_from_item_tax_template()
		return
	append = getattr(doc, "append_taxes_from_item_tax_template", None)
	if callable(append):
		append()


def _stamp_company_if_missing(doc: dict) -> dict:
	doctype = doc.get("doctype")
	if not doctype or not frappe.db.exists("DocType", doctype):
		return doc
	if doctype == "Customer":
		_refuse_outside_active_company(doctype, doc.get("name"), doc)
	meta = frappe.get_meta(doctype)
	active = get_default_company()
	if not active:
		return doc
	if meta.has_field("company") and not doc.get("company") and company_scoped(doctype):
		doc["company"] = active
	elif meta.has_field("custom_company") and not doc.get("custom_company"):
		doc["custom_company"] = active
	return doc


def _restore_missing_mandatory(doc: dict) -> dict:
	"""An edit sends the fields on the form. Mandatory fields Desk still requires stay as stored."""
	doctype = doc.get("doctype")
	name = doc.get("name")
	if not isinstance(doctype, str) or not isinstance(name, str) or not name.strip():
		return doc
	if not frappe.db.exists("DocType", doctype) or not frappe.db.exists(doctype, name):
		return doc
	from frappe.model import no_value_fields, table_fields

	meta = frappe.get_meta(doctype)
	missing = [
		df.fieldname
		for df in meta.fields
		if cint(df.reqd)
		and df.fieldtype not in no_value_fields
		and df.fieldtype not in table_fields
		and doc.get(df.fieldname) in (None, "")
	]
	if not missing:
		return doc
	stored = frappe.db.get_value(doctype, name, missing, as_dict=True) or {}
	for fieldname in missing:
		value = stored.get(fieldname)
		if value not in (None, ""):
			doc[fieldname] = value
	return doc


def _drop_unknown_child_fields(doc: dict) -> None:
	"""Drop line keys the child table does not store.

	The shared sales and purchase payload carries every column. Quotation Item
	has no income account, and a sales order item has no expense account. Desk
	never writes those, so they are removed before save.
	"""
	doctype = doc.get("doctype")
	if not isinstance(doctype, str) or not frappe.db.exists("DocType", doctype):
		return
	meta = frappe.get_meta(doctype)
	kept = {"name", "idx", "docstatus", "parent", "parentfield", "parenttype", "doctype"}
	for df in meta.fields:
		if df.fieldtype != "Table" or not isinstance(doc.get(df.fieldname), list):
			continue
		child = frappe.get_meta(df.options) if df.options else None
		if child is None:
			continue
		allowed = {field.fieldname for field in child.fields} | kept
		for row in doc[df.fieldname]:
			if not isinstance(row, dict):
				continue
			for key in list(row):
				if key not in allowed:
					row.pop(key, None)


def _refuse_foreign_line_links(doc: dict) -> None:
	"""A sales or purchase line cannot keep another company's warehouse or account."""
	company = doc.get("company") or get_default_company()
	items = doc.get("items")
	if not isinstance(company, str) or not company or not isinstance(items, list):
		return
	checks = (
		("warehouse", "Warehouse", _("Warehouse")),
		("cost_center", "Cost Center", _("Cost Center")),
		("income_account", "Account", _("Income Account")),
		("expense_account", "Account", _("Expense Account")),
	)
	for idx, row in enumerate(items, start=1):
		if not isinstance(row, dict):
			continue
		for field, doctype, label in checks:
			value = row.get(field)
			if not isinstance(value, str) or not value:
				continue
			owner = frappe.db.get_value(doctype, value, "company")
			if owner and owner != company:
				frappe.throw(
					_("Row {0}: {1} {2} does not belong to company {3}").format(idx, label, value, company)
				)


def _ensure_desk_price_list(doc: dict) -> dict:
	"""Fill Price List the way Desk does when the form did not send one.

	Party default, then Selling Settings or Buying Settings. Price List Currency
	and its exchange rate are mandatory beside it on a delivery note.
	"""
	_refuse_outside_active_company(doc.get("doctype"), doc.get("name"), doc)
	doc = _restore_missing_mandatory(doc)
	doctype = doc.get("doctype")
	if not isinstance(doctype, str) or not frappe.db.exists("DocType", doctype):
		return doc
	meta = frappe.get_meta(doctype)
	if meta.has_field("selling_price_list"):
		fieldname = "selling_price_list"
		party_type, party_field, settings = "Customer", "customer", "Selling Settings"
	elif meta.has_field("buying_price_list"):
		fieldname = "buying_price_list"
		party_type, party_field, settings = "Supplier", "supplier", "Buying Settings"
	else:
		return doc
	if not doc.get(fieldname):
		party = doc.get(party_field)
		default = None
		if isinstance(party, str) and party and frappe.db.exists(party_type, party):
			party_company = None
			if frappe.get_meta(party_type).has_field("custom_company"):
				party_company = frappe.db.get_value(party_type, party, "custom_company")
			active = doc.get("company") or get_default_company()
			if party_company and active and str(party_company) != str(active):
				frappe.throw(_("Not permitted"), frappe.PermissionError)
			default = frappe.db.get_value(party_type, party, "default_price_list")
		if not default:
			default = frappe.db.get_single_value(settings, fieldname)
		if default:
			doc[fieldname] = default
	if doc.get(fieldname) and meta.has_field("price_list_currency") and not doc.get("price_list_currency"):
		doc["price_list_currency"] = frappe.db.get_value("Price List", doc[fieldname], "currency")
	if meta.has_field("plc_conversion_rate") and not doc.get("plc_conversion_rate"):
		company = doc.get("company") if isinstance(doc.get("company"), str) else None
		company_currency = frappe.db.get_value("Company", company, "default_currency") if company else None
		price_currency = doc.get("price_list_currency")
		if not price_currency or price_currency == company_currency:
			doc["plc_conversion_rate"] = 1
		elif company_currency:
			from erpnext.setup.utils import get_exchange_rate

			doc["plc_conversion_rate"] = get_exchange_rate(price_currency, company_currency) or 1
	return doc


def _check_register_write(doctype: str) -> None:
	from taxmate.uae.register_access import require_register

	require_register(doctype, "write")
	if doctype in ("UAE Late Filing Notice", "UAE E-Invoice Log"):
		frappe.throw(_("This register is maintained by the source workflow."), frappe.PermissionError)


@frappe.whitelist(methods=["POST", "PUT"])
def insert(doc: str | dict | None = None):
	require_login()
	require_company_entitlement()
	doc = _ensure_desk_price_list(_apply_tax_template_rows(_stamp_company_if_missing(_require_doc(doc))))
	_check_register_write(doc["doctype"])
	_drop_unknown_child_fields(doc)
	_refuse_foreign_line_links(doc)
	if doc.get("doctype") == "Mode of Payment":
		from taxmate.utils.mode_of_payment import reject_foreign_mode_rows

		reject_foreign_mode_rows(doc)
	return client_insert(doc)


@frappe.whitelist(methods=["POST", "PUT"])
def save(doc: str | dict):
	require_login()
	require_company_entitlement()
	doc = _ensure_desk_price_list(_apply_tax_template_rows(_stamp_company_if_missing(_require_doc(doc))))
	_check_register_write(doc["doctype"])
	_drop_unknown_child_fields(doc)
	_refuse_foreign_line_links(doc)
	if doc.get("doctype") == "Mode of Payment" and doc.get("name"):
		from taxmate.utils.mode_of_payment import save_mode_of_payment

		return save_mode_of_payment(doc)
	return client_save(doc)


# Desk list bulk delete runs sync for ≤10 names; TaxMate SPA stays sync with a
# hard cap so a mis-click cannot queue hundreds of deletes in one request.
_BULK_DELETE_LIMIT = 50


def _assert_deletable(doctype: str, name: str) -> None:
	"""Submittable vouchers may only be deleted while draft (docstatus 0).

	Mirrors ERPNext / Frappe Desk: submitted docs must be cancelled first.
	"""
	if not frappe.db.exists(doctype, name):
		frappe.throw(_("Document {0} {1} not found").format(doctype, name), frappe.DoesNotExistError)
	if not frappe.has_permission(doctype, "delete", doc=name):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	meta = frappe.get_meta(doctype)
	if not meta.is_submittable:
		return
	docstatus = cint(frappe.db.get_value(doctype, name, "docstatus"))
	if docstatus != 0:
		frappe.throw(
			_("Only draft {0} can be deleted. Cancel submitted documents instead.").format(doctype),
			frappe.ValidationError,
		)


def _delete_one(doctype: str, name: str) -> None:
	_check_register_write(doctype)
	assert_allowed_doctype(doctype)
	if not name:
		frappe.throw(_("name is required"))
	if doctype == "Customer":
		_refuse_outside_active_company(doctype, name)
	_assert_deletable(doctype, name)
	client_delete(doctype, name)


@frappe.whitelist(methods=["DELETE", "POST"])
def delete(doctype: str, name: str):
	require_login()
	require_company_entitlement()
	_delete_one(doctype, name)
	return {"ok": True, "name": name}


@frappe.whitelist(methods=["POST"])
def bulk_delete(doctype: str, names: str | list | tuple | None = None):
	"""Delete many draft documents.

	Each name is committed independently (same idea as ``frappe.desk.reportview.delete_bulk``):
	one failure rolls back that row only and is reported in ``failed``.
	"""
	require_login()
	require_company_entitlement()
	assert_allowed_doctype(doctype)
	_check_register_write(doctype)
	names = _parse(names) or []
	if isinstance(names, str):
		names = [names]
	if not isinstance(names, (list, tuple)):
		frappe.throw(_("names must be a list"))

	clean = [str(raw or "").strip() for raw in names if str(raw or "").strip()]
	# Preserve order, drop duplicates.
	seen: set[str] = set()
	unique: list[str] = []
	for name in clean:
		if name in seen:
			continue
		seen.add(name)
		unique.append(name)

	if not unique:
		return {"deleted": [], "failed": []}

	if len(unique) > _BULK_DELETE_LIMIT:
		frappe.throw(
			_("Select at most {0} documents to delete at once").format(_BULK_DELETE_LIMIT),
			frappe.ValidationError,
		)

	deleted: list[str] = []
	failed: list[dict[str, str]] = []
	for name in unique:
		try:
			_delete_one(doctype, name)
			frappe.db.commit()
			deleted.append(name)
		except Exception as exc:
			message = _caught_message(exc)
			frappe.db.rollback()
			failed.append({"name": name, "error": message})
			frappe.clear_messages()
			frappe.local.message_log = []

	return {"deleted": deleted, "failed": failed}


def _caught_message(exc: BaseException) -> str:
	"""User-facing text from a caught throw, without a traceback."""
	import re

	from frappe.utils import strip_html

	def _plain(text: str) -> str:
		return re.sub(r"\s+", " ", strip_html(text)).strip()

	parts: list[str] = []
	for entry in list(getattr(frappe.local, "message_log", None) or []):
		try:
			row = frappe.parse_json(entry) if isinstance(entry, str) else entry
			text = row.get("message") if isinstance(row, dict) else str(entry)
		except Exception:
			text = str(entry)
		if text:
			plain = _plain(str(text))
			if plain:
				parts.append(plain)
	if parts:
		return " ".join(parts)
	return _plain(str(exc)) or type(exc).__name__


@frappe.whitelist(methods=["GET", "POST"])
def get_meta(doctype: str) -> dict[str, Any]:
	require_login()
	assert_allowed_doctype(doctype)
	if not frappe.has_permission(doctype, "read"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	meta = frappe.get_meta(doctype)
	sort_order = (meta.sort_order or "DESC").lower()
	if sort_order not in ("asc", "desc"):
		sort_order = "desc"
	return {
		"name": meta.name,
		"module": meta.module,
		"issingle": int(meta.issingle or 0),
		"is_submittable": int(meta.is_submittable or 0),
		"is_tree": int(meta.is_tree or 0),
		"autoname": meta.autoname,
		"title_field": meta.title_field,
		"search_fields": meta.search_fields,
		"sort_field": meta.sort_field or "modified",
		"sort_order": sort_order,
		"image_field": getattr(meta, "image_field", None) or None,
		"fields": [_field_meta(field, nest_children=True) for field in meta.fields],
	}


def _field_meta(field, nest_children: bool = False) -> dict[str, Any]:
	row = {
		"fieldname": field.fieldname,
		"label": field.label,
		"fieldtype": field.fieldtype,
		"options": field.options,
		"reqd": field.reqd,
		"hidden": field.hidden,
		"read_only": field.read_only,
		"default": field.default,
		"in_list_view": field.in_list_view,
		"in_standard_filter": field.in_standard_filter,
		"permlevel": field.permlevel,
		"depends_on": field.depends_on,
		"fetch_from": field.fetch_from,
	}
	if nest_children and field.fieldtype == "Table" and field.options:
		child = frappe.get_meta(field.options)
		if child.istable:
			row["fields"] = [_field_meta(f) for f in child.fields]
	return row


@frappe.whitelist(methods=["GET", "POST"])
def search_link(
	doctype: str,
	txt: str = "",
	filters: Filters = None,
	page_length: int = 10,
	searchfield: str | None = None,
	reference_doctype: str | None = None,
):
	require_login()
	require_company_entitlement()
	assert_allowed_doctype(doctype)
	filters, _or = scope_to_active_company(doctype, filters, None)
	if doctype == "Item":
		filters = _item_for_active_company(filters)
	from frappe.desk.search import search_link as desk_search_link

	return desk_search_link(
		doctype,
		txt or "",
		filters=filters,
		page_length=page_length,
		searchfield=searchfield,
		reference_doctype=reference_doctype,
	)


_VERSION_VALUE_MAX = 240
_VERSION_LIMIT_MAX = 100


def _item_for_active_company(filters):
	"""Sales and purchase item search stays inside the header company.

	Item is a soft master, so an unscoped link search returned every company's
	items. A line may pick only items tagged to the company in the header.
	"""
	company = get_default_company()
	if not company:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	filters = _parse(filters)
	if isinstance(filters, dict):
		chosen = filters.get("custom_company")
		if chosen and str(chosen) != company:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		filters["custom_company"] = company
		return filters
	rows = [list(row) for row in (filters or []) if isinstance(row, list | tuple)]
	for row in rows:
		field = row[1] if len(row) >= 4 else row[0]
		if field != "custom_company":
			continue
		if str(row[-1]) != company:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		return rows
	rows.append(["custom_company", "=", company])
	return rows


def _version_display(value: Any) -> str:
	"""Short, printable value for a Version diff cell."""
	if value is None:
		return ""
	if isinstance(value, dict):
		# Child-row snapshot — prefer a human key, else name.
		for key in ("item_code", "account", "party", "user", "title", "item_name", "name"):
			if value.get(key):
				return _version_display(value.get(key))
		return _("(row)")
	text = cstr(value).strip()
	if len(text) > _VERSION_VALUE_MAX:
		return text[: _VERSION_VALUE_MAX - 1] + "…"
	return text


def _field_labels(doctype: str) -> dict[str, str]:
	meta = frappe.get_meta(doctype)
	labels: dict[str, str] = {}
	for field in meta.fields:
		if field.fieldname:
			labels[field.fieldname] = field.label or field.fieldname
	# Standard audit fields that may appear in diffs.
	for fieldname, label in (
		("docstatus", _("Status")),
		("owner", _("Owner")),
		("modified_by", _("Last updated by")),
	):
		labels.setdefault(fieldname, label)
	return labels


def _shape_version(row: dict[str, Any], labels: dict[str, str]) -> dict[str, Any]:
	raw = row.get("data")
	try:
		data = frappe.parse_json(raw) if raw else {}
	except Exception:
		data = {}
	if not isinstance(data, dict):
		data = {}

	changed = []
	for item in data.get("changed") or []:
		if not isinstance(item, (list, tuple)) or len(item) < 3:
			continue
		field = cstr(item[0])
		changed.append(
			{
				"field": field,
				"label": labels.get(field) or field,
				"old": _version_display(item[1]),
				"new": _version_display(item[2]),
			}
		)

	added = []
	for item in data.get("added") or []:
		if not isinstance(item, (list, tuple)) or len(item) < 2:
			continue
		table = cstr(item[0])
		added.append(
			{
				"table": table,
				"label": labels.get(table) or table,
				"summary": _version_display(item[1]),
			}
		)

	removed = []
	for item in data.get("removed") or []:
		if not isinstance(item, (list, tuple)) or len(item) < 2:
			continue
		table = cstr(item[0])
		removed.append(
			{
				"table": table,
				"label": labels.get(table) or table,
				"summary": _version_display(item[1]),
			}
		)

	row_changed = []
	for item in data.get("row_changed") or []:
		if not isinstance(item, (list, tuple)) or len(item) < 4:
			continue
		table = cstr(item[0])
		fields = []
		for cell in item[3] or []:
			if not isinstance(cell, (list, tuple)) or len(cell) < 3:
				continue
			field = cstr(cell[0])
			fields.append(
				{
					"field": field,
					"label": labels.get(field) or field,
					"old": _version_display(cell[1]),
					"new": _version_display(cell[2]),
				}
			)
		row_changed.append(
			{
				"table": table,
				"label": labels.get(table) or table,
				"row": cint(item[1]),
				"row_name": cstr(item[2]),
				"fields": fields,
			}
		)

	return {
		"name": row.get("name"),
		"owner": row.get("owner"),
		"creation": row.get("creation"),
		"changed": changed,
		"added": added,
		"removed": removed,
		"row_changed": row_changed,
	}


@frappe.whitelist(methods=["GET", "POST"])
def get_versions(doctype: str, name: str, limit: int = 50) -> dict[str, Any]:
	"""Field-level change history for one document.

	Uses the Version table (track_changes). Callers must have read
	permission on the source document. Version itself is not catalogued
	for direct SPA list access.
	"""
	require_login()
	require_company_entitlement()
	assert_allowed_doctype(doctype)
	if not name:
		frappe.throw(_("name is required"))
	if not frappe.db.exists(doctype, name):
		frappe.throw(_("Document {0} {1} not found").format(doctype, name), frappe.DoesNotExistError)
	if not frappe.has_permission(doctype, "read", doc=name):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	meta = frappe.get_meta(doctype)
	limit = min(max(cint(limit), 1), _VERSION_LIMIT_MAX)
	owner, creation = frappe.db.get_value(doctype, name, ["owner", "creation"]) or (None, None)

	versions: list[dict[str, Any]] = []
	if meta.track_changes:
		rows = frappe.get_all(
			"Version",
			filters={"ref_doctype": doctype, "docname": cstr(name)},
			fields=["name", "owner", "creation", "data"],
			limit_page_length=limit,
			order_by="creation desc",
		)
		labels = _field_labels(doctype)
		versions = [_shape_version(row, labels) for row in rows]

	owners = {owner} | {row.get("owner") for row in versions if row.get("owner")}
	owners.discard(None)
	owners.discard("")
	full_names: dict[str, str] = {}
	if owners:
		for row in frappe.get_all(
			"User",
			filters={"name": ("in", list(owners))},
			fields=["name", "full_name"],
		):
			full_names[row.name] = row.full_name or row.name

	for row in versions:
		user = row.get("owner")
		row["owner_name"] = full_names.get(user) or user

	return {
		"track_changes": bool(meta.track_changes),
		"created_by": owner,
		"created_by_name": full_names.get(owner) or owner,
		"created_on": creation,
		"versions": versions,
	}
