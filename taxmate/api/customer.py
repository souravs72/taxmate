"""Customer Desk actions for the company-scoped TaxMate form."""

from typing import Any

import frappe
from frappe import _

from taxmate.api.resource import (
	_refuse_outside_active_company,
	assert_company_read,
	require_company_entitlement,
	require_login,
	scope_to_active_company,
)
from taxmate.utils.company import get_default_company


def _customer(name: str, permission: str = "read"):
	require_login()
	require_company_entitlement()
	_refuse_outside_active_company("Customer", name)
	doc = frappe.get_doc("Customer", name)
	doc.check_permission(permission)
	return doc


@frappe.whitelist(methods=["GET"])
def overview(name: str, period: str = "Current Fiscal Year") -> dict[str, Any]:
	from erpnext.selling.doctype.customer.customer_overview import (
		get_customer_companies,
		get_customer_overview,
	)

	doc = _customer(name)
	company = get_default_company()
	if company not in get_customer_companies(name):
		return {"empty": True}
	result = get_customer_overview(name, company, period)
	if doc.loyalty_program:
		doc.load_dashboard_info()
		for row in doc.get_onload("dashboard_info") or []:
			if row.get("company") == company:
				result["loyalty_points"] = row.get("loyalty_points")
	return result


@frappe.whitelist(methods=["GET"])
def receivables(name: str) -> dict[str, Any] | None:
	from erpnext.selling.doctype.customer.customer_overview import get_customer_receivables

	_customer(name)
	return get_customer_receivables(name, get_default_company())


@frappe.whitelist(methods=["GET"])
def transactions(name: str, kind: str = "All", limit: int = 20) -> list:
	from erpnext.selling.doctype.customer.customer_overview import get_customer_transactions

	_customer(name)
	return get_customer_transactions(name, get_default_company(), kind, max(1, min(limit, 100)))


@frappe.whitelist(methods=["GET"])
def items(name: str) -> dict[str, Any]:
	from erpnext.selling.doctype.party_specific_item.party_specific_item import (
		get_frequently_ordered_items,
		get_party_specific_items,
	)

	doc = _customer(name)
	write = doc.has_permission("write")
	return {
		"frequent": get_frequently_ordered_items("Customer", name)
		if frappe.has_permission("Sales Order") and frappe.has_permission("Item")
		else None,
		"rules": get_party_specific_items("Customer", name)
		if frappe.has_permission("Party Specific Item")
		else None,
		"create": write and frappe.has_permission("Party Specific Item", "create"),
		"remove": write and frappe.has_permission("Party Specific Item", "delete"),
	}


@frappe.whitelist(methods=["POST"])
def change_item(name: str, kind: str = "", value: str = "", remove: str = "") -> None:
	_customer(name, "write")
	if remove:
		rule = frappe.get_doc("Party Specific Item", remove)
		if rule.party_type != "Customer" or rule.party != name:
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		rule.check_permission("delete")
		rule.delete()
		return
	if kind not in ("Item", "Item Group", "Brand") or not value:
		frappe.throw(_("Invalid item restriction"))
	_refuse_outside_active_company(kind, value)
	frappe.get_doc(kind, value).check_permission("read")
	frappe.get_doc(
		{
			"doctype": "Party Specific Item",
			"party_type": "Customer",
			"party": name,
			"restrict_based_on": kind,
			"based_on_value": value,
		}
	).insert()


@frappe.whitelist(methods=["POST"])
def link_supplier(name: str, supplier: str) -> None:
	from erpnext.accounts.doctype.party_link.party_link import create_party_link

	_customer(name)
	if not _can_link():
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	_refuse_outside_active_company("Supplier", supplier)
	frappe.get_doc("Supplier", supplier).check_permission("read")
	create_party_link("Customer", name, supplier)


def _can_link() -> bool:
	return bool(
		frappe.db.get_single_value("Accounts Settings", "enable_common_party_accounting")
		and frappe.has_permission("Party Link", "create")
	)


@frappe.whitelist(methods=["GET"])
def defaults() -> dict[str, Any]:
	require_login()
	require_company_entitlement()
	frappe.has_permission("Customer", "read", throw=True)
	settings = frappe.get_cached_doc("Selling Settings")
	return {
		"can_link": _can_link(),
		"customer_group": settings.customer_group
		if settings.customer_group
		and not frappe.db.get_value("Customer Group", settings.customer_group, "is_group")
		else "",
		"territory": settings.territory
		if settings.territory and not frappe.db.get_value("Territory", settings.territory, "is_group")
		else "",
		"default_price_list": settings.selling_price_list,
		"currency": frappe.get_cached_value("Company", get_default_company(), "default_currency"),
		"create": [
			dt
			for dt in (
				"Customer",
				"Address",
				"Contact",
				"Sales Order",
				"Payment Entry",
				"Quotation",
				"Opportunity",
				"Bank Account",
				"Pricing Rule",
				"Event",
			)
			if frappe.has_permission(dt, "create")
		],
	}


@frappe.whitelist(methods=["GET"])
def commission(partner: str) -> float:
	require_login()
	require_company_entitlement()
	frappe.has_permission("Customer", "read", throw=True)
	_refuse_outside_active_company("Sales Partner", partner)
	doc = frappe.get_doc("Sales Partner", partner)
	doc.check_permission("read")
	return doc.commission_rate or 0


@frappe.whitelist(methods=["POST"])
def lookup(doctype: str, txt: str = "", page_length: int = 12) -> list:
	"""Link-only lookups. Never open User or setup masters to generic CRUD."""
	from frappe.desk.search import search_link

	require_login()
	require_company_entitlement()
	frappe.has_permission("Customer", "read", throw=True)
	if doctype == "User":
		company = get_default_company()
		assert_company_read(company)
		if not company or not frappe.has_permission("User", "select"):
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		members = frappe.get_all(
			"User Permission", filters={"allow": "Company", "for_value": company}, pluck="user"
		)
		filters = {"enabled": 1, "name": ["in", members or [""]], "ignore_user_type": True}
	elif doctype in (
		"Gender",
		"Tax Withholding Group",
		"Tax Withholding Category",
		"Sales Partner",
		"Market Segment",
		"Industry Type",
		"Language",
		"Sales Person",
	):
		# The search API has no or_filters argument. Request the single-filter form for soft masters.
		filters, _or = scope_to_active_company(doctype, {}, [["name", "like", f"%{txt}%"]])
	else:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return search_link(
		doctype, txt, filters=filters, page_length=max(1, min(page_length, 20)), reference_doctype="Customer"
	)


@frappe.whitelist(methods=["GET"])
def activity(name: str) -> dict[str, Any]:
	import frappe.share
	from frappe.desk.form.load import get_assignments, get_comments

	from taxmate.api.party_links import _plain

	doc = _customer(name)
	comments = get_comments(
		"Customer",
		name,
		[
			"Comment",
			"Assigned",
			"Assignment Completed",
			"Shared",
			"Unshared",
			"Attachment",
			"Attachment Removed",
			"Created",
			"Edit",
		],
	)
	return {
		"permissions": {p: doc.has_permission(p) for p in ("write", "delete", "share", "email", "print")},
		"comments": [
			{"by": row.owner, "when": row.creation, "text": _plain(row.content)} for row in comments
		],
		"tags": [tag for tag in (doc.get("_user_tags") or "").split(",") if tag],
		"assigned": [row.owner for row in get_assignments("Customer", name)],
		"shared": [row.user for row in frappe.share.get_users("Customer", name) if row.user]
		if doc.has_permission("share")
		else [],
	}


@frappe.whitelist(methods=["POST"])
def annotate(
	name: str, action: str, text: str, when: str = "", subject: str = "", recipient: str = ""
) -> None:
	from html import escape

	from frappe.automation.doctype.reminder.reminder import create_new_reminder
	from frappe.core.doctype.communication.email import make
	from frappe.desk.doctype.tag.tag import add_tag, remove_tag
	from frappe.desk.form.utils import add_comment

	doc = _customer(name)
	text = text.strip()
	if not text:
		frappe.throw(_("A value is required"))
	content = escape(text).replace("\n", "<br>")
	if action == "comment":
		add_comment("Customer", name, content, frappe.session.user, frappe.utils.get_fullname())
	elif action in ("tag", "untag"):
		doc.check_permission("write")
		if "," in text:
			frappe.throw(_("Invalid tag"))
		(add_tag if action == "tag" else remove_tag)(text, "Customer", name)
	elif action == "remind" and when:
		create_new_reminder(when, content, "Customer", name)
	elif action == "email" and recipient and subject:
		doc.check_permission("email")
		make(
			doctype="Customer",
			name=name,
			content=content,
			recipients=recipient,
			subject=subject,
			send_email=True,
		)
	elif action == "event" and when:
		frappe.get_doc(
			{
				"doctype": "Event",
				"subject": text,
				"starts_on": when,
				"event_type": "Private",
				"event_participants": [{"reference_doctype": "Customer", "reference_docname": name}],
			}
		).insert()
	else:
		frappe.throw(_("Invalid action"))


@frappe.whitelist(methods=["POST"])
def collaborate(name: str, action: str, user: str, write: bool = False) -> None:
	import frappe.share
	from frappe.desk.form import assign_to

	from taxmate.api.users import _belongs_to_company

	doc = _customer(name)
	if not user or not _belongs_to_company(user, get_default_company()):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	frappe.share.validate_user_access(user, _("User"))
	if action in ("share", "unshare"):
		doc.check_permission("share")
		if action == "share":
			frappe.share.add("Customer", name, user=user, read=1, write=write)
		else:
			frappe.share.remove("Customer", name, user)
	elif action in ("assign", "unassign"):
		doc.check_permission("write")
		if action == "assign":
			if not frappe.has_permission("Customer", "read", doc=doc, user=user):
				frappe.throw(_("Share the customer with this user first"), frappe.PermissionError)
			assign_to.add({"doctype": "Customer", "name": name, "assign_to": [user]})
		else:
			assign_to.remove("Customer", name, user)
	else:
		frappe.throw(_("Invalid action"))


@frappe.whitelist(methods=["POST"])
def rename(name: str, new_name: str) -> str:
	doc = _customer(name, "write")
	doc.rename(new_name.strip())
	return doc.name


@frappe.whitelist(methods=["GET"])
def duplicate(name: str) -> dict[str, Any]:
	from frappe.model.document import copy_doc

	doc = _customer(name)
	frappe.has_permission("Customer", "create", throw=True)
	doc.apply_fieldlevel_read_permissions()
	return copy_doc(doc, ignore_no_copy=False).as_dict()
