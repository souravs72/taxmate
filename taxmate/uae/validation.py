"""TRN and Address validation for UAE parties."""

from __future__ import annotations

import re

import frappe
from frappe import _

from taxmate.uae.constants import UAE_COUNTRY, UAE_EMIRATES, UAE_TRN_LENGTH

# IBR-132-AE: 15 digits, starts with 1, ends with 03.
_TRN_RE = re.compile(rf"^1\d{{{UAE_TRN_LENGTH - 3}}}03$")


def get_taxmate_settings():
	"""Return TaxMate Settings if the DocType exists, else None."""
	if not frappe.db.exists("DocType", "TaxMate Settings"):
		return None
	return frappe.get_single("TaxMate Settings")


def setting_enabled(fieldname: str, default: int = 0) -> bool:
	"""Read a TaxMate Settings Check, using ``default`` when the row is missing.

	Frappe Check values are 0/1, never None, after the first Singles save. New
	Checks on an existing Single stay 0 until a patch writes the intended default.
	"""
	settings = get_taxmate_settings()
	if not settings or not settings.meta.has_field(fieldname):
		return bool(default)
	if not singles_field_is_set(fieldname):
		return bool(default)
	return bool(settings.get(fieldname))


def singles_field_is_set(fieldname: str) -> bool:
	"""True when TaxMate Settings already has a tabSingles row for ``fieldname``."""
	if not frappe.db.exists("DocType", "TaxMate Settings"):
		return False
	return bool(frappe.db.exists("Singles", {"doctype": "TaxMate Settings", "field": fieldname}))


def normalize_trn(trn: str | None) -> str | None:
	if trn is None:
		return None
	cleaned = re.sub(r"\s+", "", str(trn).strip())
	return cleaned or None


def is_valid_uae_trn(trn: str | None) -> bool:
	normalized = normalize_trn(trn)
	if not normalized:
		return False
	return bool(_TRN_RE.match(normalized))


def validate_trn(trn: str | None, label: str = "Tax ID"):
	"""Raise if TRN is set but not a valid 15-digit UAE TRN."""
	normalized = normalize_trn(trn)
	if not normalized:
		return
	if not is_valid_uae_trn(normalized):
		frappe.throw(
			_("{0} must be a 15-digit UAE TRN starting with 1 and ending with 03.").format(label),
			title=_("Invalid TRN"),
		)


def should_enforce_trn() -> bool:
	settings = get_taxmate_settings()
	return bool(settings and settings.enforce_trn_validation)


def should_require_emirate() -> bool:
	settings = get_taxmate_settings()
	return bool(settings and settings.require_emirate_on_address)


def _normalize_tax_id_on_doc(doc) -> None:
	"""Strip whitespace from tax_id so stored value matches validation."""
	if not doc.get("tax_id"):
		return
	doc.tax_id = normalize_trn(doc.tax_id)


def validate_company_trn(doc, method=None):
	if doc.country != UAE_COUNTRY:
		return
	_normalize_tax_id_on_doc(doc)
	if should_enforce_trn():
		validate_trn(doc.tax_id, _("Company Tax ID (TRN)"))


def _party_is_uae(doc) -> bool:
	"""True when the party is clearly UAE-scoped (not via default-company fallback alone)."""
	if doc.doctype == "Supplier" and getattr(doc, "country", None) == UAE_COUNTRY:
		return True

	# Customer (and Supplier without country): use linked Address country
	if doc.name and not doc.is_new():
		addresses = frappe.get_all(
			"Dynamic Link",
			filters={
				"link_doctype": doc.doctype,
				"link_name": doc.name,
				"parenttype": "Address",
			},
			pluck="parent",
		)
		for address_name in addresses:
			if frappe.db.get_value("Address", address_name, "country") == UAE_COUNTRY:
				return True

	return False


def assign_party_company(doc, method=None) -> None:
	"""Stamp active company onto Customer/Supplier if not set."""
	if not getattr(doc, "meta", None) or not doc.meta.has_field("custom_company"):
		return
	if doc.get("custom_company"):
		return
	from taxmate.utils.company import get_default_company

	company = (
		get_default_company()
		or frappe.defaults.get_user_default("company")
		or frappe.defaults.get_global_default("Company")
	)
	if company and frappe.db.exists("Company", company):
		doc.custom_company = company


def validate_party_trn(doc, method=None):
	"""Validate Customer / Supplier tax_id when TaxMate enforces TRN.

	A filled tax_id is always checked, including on a new Customer. New
	Customers have no Address yet, so ``_party_is_uae`` used to skip them and
	the invalid TRN was stored before the address insert could fail.
	"""
	if not should_enforce_trn():
		return

	_normalize_tax_id_on_doc(doc)
	label = _("Customer Tax ID (TRN)") if doc.doctype == "Customer" else _("Supplier Tax ID (TRN)")
	if doc.get("tax_id"):
		validate_trn(doc.tax_id, label)
		return
	if not _party_is_uae(doc):
		return
	validate_trn(doc.tax_id, label)


def validate_address_emirate(doc, method=None):
	"""Require Emirate on UAE addresses when TaxMate setting is enabled."""
	if not should_require_emirate():
		return
	if doc.country != UAE_COUNTRY:
		return

	emirate = doc.get("emirate")
	if not emirate and doc.get("state") in UAE_EMIRATES:
		# ERPNext's make_address (Supplier/Customer quick entry) fills State only.
		emirate = doc.state
		doc.emirate = emirate
	if not emirate:
		frappe.throw(
			_("Emirate is required on addresses in {0}.").format(UAE_COUNTRY),
			title=_("Missing Emirate"),
		)
	if emirate not in UAE_EMIRATES:
		frappe.throw(
			_("Emirate must be one of: {0}").format(", ".join(UAE_EMIRATES)),
			title=_("Invalid Emirate"),
		)


def assign_address_contact_company(doc, method=None) -> None:
	"""Stamp Address/Contact.custom_company from active company or Dynamic Links."""
	if doc.doctype not in ("Address", "Contact"):
		return
	if not getattr(doc, "meta", None) or not doc.meta.has_field("custom_company"):
		return
	if not doc.get("custom_company"):
		company = _company_from_links(doc)
		if not company:
			from taxmate.utils.company import get_default_company

			company = (
				get_default_company()
				or frappe.defaults.get_user_default("company")
				or frappe.defaults.get_global_default("Company")
			)
		if company and frappe.db.exists("Company", company):
			doc.custom_company = company
	# After the stamp as well as before it. ignore_permissions inserts (scan
	# address creation) skip has_permission, which is the other place a link to
	# another company's party is refused.
	if doc.get("custom_company"):
		_refuse_foreign_party_links(doc)


def _refuse_foreign_party_links(doc) -> None:
	"""An Address/Contact may not claim a Customer/Supplier of another company.

	A new record checks every link; a saved one only the links this save adds,
	so legacy rows still save while no new cross-company link gets in.
	"""
	before = None if doc.is_new() else doc.get_doc_before_save()
	known = {
		(row.get("link_doctype"), row.get("link_name"))
		for row in (before.get("links") if before else []) or []
	}
	for row in doc.get("links") or []:
		key = (row.get("link_doctype"), row.get("link_name"))
		if key[0] not in ("Customer", "Supplier") or key in known:
			continue
		owner = _link_company(*key)
		if owner and owner != doc.custom_company:
			frappe.throw(
				frappe._("{0} {1} belongs to another company.").format(frappe._(key[0]), key[1]),
				frappe.PermissionError,
			)


def companies_from_links(doc) -> list[str | None]:
	"""Company of each Address/Contact Dynamic Link, None where a link has none."""
	return [_link_company(row.get("link_doctype"), row.get("link_name")) for row in doc.get("links") or []]


def _link_company(link_dt: str | None, link_name: str | None) -> str | None:
	if not link_dt or not link_name:
		return None
	if link_dt == "Company":
		return link_name if frappe.db.exists("Company", link_name) else None
	if link_dt in ("Customer", "Supplier") and frappe.get_meta(link_dt).has_field("custom_company"):
		return frappe.db.get_value(link_dt, link_name, "custom_company") or None
	if link_dt in (
		"Lead",
		"Opportunity",
		"Sales Invoice",
		"Purchase Invoice",
		"Sales Order",
		"Purchase Order",
	):
		if frappe.get_meta(link_dt).has_field("company"):
			return frappe.db.get_value(link_dt, link_name, "company") or None
	return None


def _company_from_links(doc) -> str | None:
	"""Resolve company from Address/Contact Dynamic Links."""
	for row in doc.get("links") or []:
		link_dt = row.get("link_doctype")
		link_name = row.get("link_name")
		if not link_dt or not link_name:
			continue
		if link_dt == "Company" and frappe.db.exists("Company", link_name):
			return link_name
		if link_dt in ("Customer", "Supplier") and frappe.get_meta(link_dt).has_field("custom_company"):
			comp = frappe.db.get_value(link_dt, link_name, "custom_company")
			if comp:
				return comp
		if link_dt in (
			"Lead",
			"Opportunity",
			"Sales Invoice",
			"Purchase Invoice",
			"Sales Order",
			"Purchase Order",
		):
			if frappe.get_meta(link_dt).has_field("company"):
				comp = frappe.db.get_value(link_dt, link_name, "company")
				if comp:
					return comp
	return None


def assign_master_company(doc, method=None) -> None:
	"""Stamp custom_company on soft/strict masters when blank."""
	from taxmate.setup.company_fields import SOFT_CUSTOM_COMPANY, STRICT_CUSTOM_COMPANY

	if doc.doctype not in (SOFT_CUSTOM_COMPANY | STRICT_CUSTOM_COMPANY):
		return
	if doc.doctype == "Mode of Payment":
		from taxmate.utils.mode_of_payment import preserve_other_company_accounts

		preserve_other_company_accounts(doc)
	if not getattr(doc, "meta", None) or not doc.meta.has_field("custom_company"):
		return
	if doc.doctype == "Mode of Payment":
		# One account row tags the mode to that company. Several companies share
		# the mode; tagging it would hide it from the others, so clear the tag
		# whenever a second company is linked.
		companies = {row.get("company") for row in (doc.get("accounts") or []) if row.get("company")}
		if len(companies) > 1:
			doc.custom_company = None
		elif len(companies) == 1 and not doc.get("custom_company"):
			doc.custom_company = next(iter(companies))
		return
	if doc.get("custom_company"):
		return
	if doc.doctype == "Batch" and doc.get("item"):
		item_co = None
		if frappe.get_meta("Item").has_field("custom_company"):
			item_co = frappe.db.get_value("Item", doc.item, "custom_company")
		if item_co:
			doc.custom_company = item_co
			return
	from taxmate.utils.company import get_default_company

	company = (
		get_default_company()
		or frappe.defaults.get_user_default("company")
		or frappe.defaults.get_global_default("Company")
	)
	if company and frappe.db.exists("Company", company):
		doc.custom_company = company
