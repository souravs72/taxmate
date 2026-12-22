"""TaxMate role ceilings and company membership. Never expand native DocPerm."""

from __future__ import annotations

import frappe
from frappe import _

from taxmate.setup.access_rules import STAFF
from taxmate.setup.spa_roles import ALL_MARKER_ROLE_NAMES, MARKER, spa_roles_of

CA_FIELD = "taxmate_assigned_accountant"
OWNER_FIELD = "custom_taxmate_owner"


def client_role(user):
	if user in ("Administrator", "Guest"):
		return None
	roles = set(frappe.get_roles(user))
	if not roles.intersection(ALL_MARKER_ROLE_NAMES):
		return None
	keys = spa_roles_of(user)
	if len(keys) != 1 or "System Manager" in roles:
		return "conflict"
	return keys[0]


def principals(company, role, *, lock=False):
	"""Include disabled accounts so re-enabling a prior CA cannot restore a second grant."""
	grants = frappe.db.get_values(
		"User Permission",
		filters={"allow": "Company", "for_value": company},
		pluck=True,
		fieldname="user",
		for_update=lock,
	)
	if not grants:
		return set()
	return set(
		frappe.db.get_values(
			"Has Role",
			filters={"parenttype": "User", "parent": ["in", grants], "role": MARKER[role]},
			pluck=True,
			fieldname="parent",
			for_update=lock,
		)
	)


def company_grants(user):
	"""Read direct grants, excluding inherited descendants and other DocType-specific grants."""
	role = client_role(user)
	if role == "conflict":
		return []
	filters = {"allow": "Company", "user": user}
	if role:
		filters["apply_to_all_doctypes"] = 1
	names = set(frappe.get_all("User Permission", filters=filters, pluck="for_value"))
	if not role:
		return sorted(names)
	if role != "accountant" and len(names) != 1:
		return []
	if role in STAFF:
		return sorted(names)
	field = CA_FIELD if role == "accountant" else OWNER_FIELD
	if not names:
		return []
	# Fetch the entire portfolio in bounded queries, including competing grants.
	companies = frappe.get_all("Company", filters={"name": ["in", list(names)]}, fields=["name", field])
	grants = frappe.get_all(
		"User Permission",
		filters={"allow": "Company", "for_value": ["in", list(names)]},
		fields=["user", "for_value"],
	)
	holders = set(
		frappe.get_all(
			"Has Role",
			filters={
				"parenttype": "User",
				"parent": ["in", list({g.user for g in grants})],
				"role": MARKER[role],
			},
			pluck="parent",
		)
	)
	conflicts = {g.for_value for g in grants if g.user in holders and g.user != user}
	return sorted(
		c.name
		for c in companies
		if user in holders and c.name not in conflicts and c.get(field) in (None, "", user)
	)


def protect_company(doc, method=None):
	old = doc.get_doc_before_save()
	for key in (CA_FIELD, OWNER_FIELD):
		if (doc.get(key) or "") != ((old.get(key) if old else None) or ""):
			frappe.throw(
				_("Use the platform assignment action to change the owner or accountant."),
				frappe.PermissionError,
			)


def check_grant(doc, method=None):
	if doc.allow != "Company":
		return
	role = client_role(doc.user)
	if not role:
		return
	frappe.db.get_value("User", doc.user, "name", for_update=True)
	company = frappe.db.get_value(
		"Company", doc.for_value, [CA_FIELD, OWNER_FIELD], as_dict=True, for_update=True
	)
	if not company or role == "conflict":
		frappe.throw(_("Resolve conflicting company roles before granting access."), frappe.PermissionError)
	if role == "accountant" and company.get(CA_FIELD) != doc.user:
		frappe.throw(_("Assign the accountant through the platform team."), frappe.PermissionError)
	if role != "accountant" and frappe.db.get_value(
		"User Permission",
		{"user": doc.user, "allow": "Company", "for_value": ["!=", doc.for_value]},
		"name",
		for_update=True,
	):
		frappe.throw(_("A business user belongs to one company."), frappe.PermissionError)
	if role == "owner" and (
		company.get(OWNER_FIELD) not in ("", None, doc.user)
		or principals(doc.for_value, role, lock=True) - {doc.user}
	):
		frappe.throw(_("This company already has an owner."), frappe.PermissionError)
	doc.hide_descendants = 1


# These masters use custom_company, which Frappe's standard Company link
# validation cannot infer. Check native form saves and mapped documents too.
_COMMERCIAL = frozenset(
	{
		"Quotation",
		"Sales Order",
		"Delivery Note",
		"Sales Invoice",
		"Purchase Invoice",
		"Supplier Quotation",
		"Purchase Order",
		"Purchase Receipt",
		"Request for Quotation",
		"Material Request",
		"Payment Entry",
		"Journal Entry",
		"Opportunity",
		"Stock Entry",
		"Stock Reconciliation",
		"Pick List",
	}
)


def validate_commercial_links(doc, method=None):
	if doc.doctype not in _COMMERCIAL or not client_role(frappe.session.user):
		return
	from taxmate.setup.company_fields import STRICT_CUSTOM_COMPANY
	from taxmate.utils.company import get_default_company

	company = get_default_company()
	if not company or doc.get("company") != company:
		frappe.throw(_("Select the company first."), frappe.PermissionError)
	links = {}
	for row in (doc, *doc.get_all_children()):
		for field in row.meta.fields:
			if field.fieldtype not in ("Link", "Dynamic Link"):
				continue
			target = row.get(field.options) if field.fieldtype == "Dynamic Link" else field.options
			if target != "Item" and target not in STRICT_CUSTOM_COMPANY:
				continue
			value = row.get(field.fieldname)
			if value:
				links.setdefault(target, set()).add(value)

	for target, names in links.items():
		# Read only ownership, including records the caller cannot read.
		owners = frappe.get_all(
			target, filters={"name": ["in", sorted(names)]}, fields=["name", "custom_company"]
		)
		if len(owners) != len(names) or any(
			row.custom_company != company and (row.custom_company or target in STRICT_CUSTOM_COMPANY)
			for row in owners
		):
			frappe.throw(_("Select records from the active company."), frappe.PermissionError)
