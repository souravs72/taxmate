"""Platform-only CA assignment and transfer for the selected client."""

from functools import partial

import frappe
from frappe import _
from frappe.permissions import add_user_permission
from frappe.utils import escape_html

from taxmate.setup.access import CA_FIELD, client_role, company_grants, principals
from taxmate.setup.spa_roles import ASSIGNMENT_ROLE, MARKER
from taxmate.utils.company import get_default_company


def delegated_companies(user):
	if (
		user in ("Administrator", "Guest")
		or ASSIGNMENT_ROLE not in frappe.get_roles(user)
		or client_role(user)
	):
		return []
	platform = frappe.db.get_single_value("TaxMate Settings", "platform_company")
	return sorted(
		set(
			frappe.get_all(
				"User Permission",
				filters={"user": user, "allow": "Company", "apply_to_all_doctypes": 1, "hide_descendants": 1},
				pluck="for_value",
			)
		)
		- {platform}
	)


def _company(company, lock=False):
	user = frappe.session.user
	if user == "Administrator":
		if not company or company != get_default_company():
			frappe.throw(_("Select the client company first."), frappe.PermissionError)
	else:
		# Delegation grants only this action, never unrestricted books or team management.
		frappe.only_for(ASSIGNMENT_ROLE)
		if (
			not company
			or client_role(user)
			or not frappe.db.get_value(
				"User Permission",
				{
					"user": user,
					"allow": "Company",
					"for_value": company,
					"apply_to_all_doctypes": 1,
					"hide_descendants": 1,
				},
				"name",
				for_update=lock,
			)
		):
			raise frappe.PermissionError
	if company == frappe.db.get_single_value("TaxMate Settings", "platform_company"):
		frappe.throw(_("Platform companies do not have client assignments."), frappe.PermissionError)
	doc = frappe.get_doc("Company", company, for_update=lock)
	if user == "Administrator":
		doc.check_permission("write")
	return doc


def _current(doc, lock=False):
	holders = principals(doc.name, "accountant", lock=lock)
	if doc.get(CA_FIELD):
		holders.add(doc.get(CA_FIELD))
	if len(holders) > 1:
		frappe.throw(_("Conflicting accountant records require platform reconciliation."))
	return next(iter(holders), "")


@frappe.whitelist(methods=["GET"])
def get_assignment(company: str) -> dict:
	doc = _company(company)
	names = frappe.get_all(
		"Has Role", filters={"parenttype": "User", "role": MARKER["accountant"]}, pluck="parent"
	)
	users = (
		frappe.get_all(
			"User",
			filters={"name": ["in", names], "enabled": 1},
			fields=["name", "full_name"],
			order_by="full_name",
		)
		if names
		else []
	)
	return {
		"current": _current(doc),
		"modified": str(doc.modified),
		"confirmed": bool(doc.get(CA_FIELD)),
		"choices": [u for u in users if client_role(u.name) == "accountant"],
	}


def _invalidate_drafts(company, previous):
	"""Withdraw draft sign-offs involving the departing CA. Preserve filed evidence."""
	from taxmate.uae.filing import CT, VAT

	for doctype in (CT, VAT):
		rows = frappe.db.get_values(
			doctype,
			filters={"company": company, "docstatus": 0},
			fieldname=["name", "prepared_by", "reviewed_by"],
			as_dict=True,
			for_update=True,
		)
		for row in rows:
			if previous not in (row.prepared_by, row.reviewed_by):
				continue
			fields = {"reviewed_by": None, "reviewed_on": None, "review_snapshot": None}
			if row.prepared_by == previous:
				fields.update(prepared_by=None, generated_on=None)
			if doctype == VAT:
				fields["status"] = "Draft"
			frappe.db.set_value(doctype, row.name, fields)


@frappe.whitelist(methods=["POST"])
def assign_accountant(company: str, accountant: str, previous: str, modified: str, reason: str) -> dict:
	doc = _company(company, lock=True)
	current = _current(doc, lock=True)
	if str(doc.modified) != modified or previous != current:
		frappe.throw(
			_("Assignment changed. Reload the company and review again."), frappe.TimestampMismatchError
		)
	if not reason.strip() or len(reason) > 500:
		frappe.throw(_("Give a reason of up to 500 characters."))
	if (
		not accountant
		or not frappe.db.get_value("User", accountant, "enabled", for_update=True)
		or client_role(accountant) != "accountant"
	):
		frappe.throw(_("Select an enabled TaxMate accountant."))
	if current and client_role(current) != "accountant":
		frappe.throw(_("Resolve the previous accountant's conflicting roles before transfer."))
	if current and current != accountant:
		from frappe.sessions import clear_sessions

		from taxmate.api.mobile_auth import revoke_user_devices

		_invalidate_drafts(company, current)
		revoke_user_devices(current)
		frappe.db.after_commit.add(partial(clear_sessions, user=current, force=True))
		for grant in frappe.db.get_values(
			"User Permission",
			filters={"allow": "Company", "user": current, "for_value": company},
			pluck=True,
			fieldname="name",
			for_update=True,
		):
			frappe.delete_doc("User Permission", grant, ignore_permissions=True)
	doc.db_set(CA_FIELD, accountant)
	add_user_permission("Company", company, accountant, ignore_permissions=True, hide_descendants=1)

	if principals(company, "accountant", lock=True) != {accountant} or company not in company_grants(
		accountant
	):
		frappe.throw(_("Unable to reconcile the new assignment."))
	from taxmate.api.delegation import record

	record(
		company,
		"Assignment",
		{"previous": current, "accountant": accountant, "reason": reason.strip(), "revision": modified},
	)
	doc.add_comment(
		"Info",
		escape_html(
			_("Accountant assignment {0} → {1}. {2}").format(current or "—", accountant, reason.strip())
		),
	)
	for user in {current, accountant} - {""}:
		frappe.clear_cache(user=user)
		frappe.publish_realtime("taxmate_access_changed", user=user, after_commit=True)
	return {"company": company, "accountant": accountant}
