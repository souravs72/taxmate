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

BATCH_FIELDS = (
	"customer_group",
	"territory",
	"customer_type",
	"default_currency",
	"default_price_list",
	"payment_terms",
	"disabled",
	"on_hold",
	"release_date",
	"tax_category",
)


@frappe.whitelist(methods=["GET"])
def print_selected(
	names: str, print_format: str = "", language: str = "", letterhead: int = 1
) -> dict[str, Any]:
	from taxmate.api.printing import render

	require_login()
	selection = frappe.parse_json(names)
	if (
		not isinstance(selection, list)
		or not 1 <= len(selection) <= 50
		or not all(isinstance(n, str) and n for n in selection)
	):
		frappe.throw(_("Select between 1 and 50 customers"))
	docs = [_customer(n, "print") for n in dict.fromkeys(selection)]
	pages = [render("Customer", doc.name, print_format, language, letterhead) for doc in docs]
	return {**pages[0], "html": '<div style="break-before:page"></div>'.join(page["html"] for page in pages)}


def _customer(name: str, permission: str = "read"):
	return _party(name, "Customer", permission)


def _party(name: str, party_type: str, permission: str = "read"):
	if party_type not in ("Customer", "Supplier"):
		frappe.throw(_("Invalid party type"))
	require_login()
	require_company_entitlement()
	_refuse_outside_active_company(party_type, name)
	doc = frappe.get_doc(party_type, name)
	doc.check_permission(permission)
	return doc


@frappe.whitelist(methods=["POST"])
def attach_pdf(name: str) -> None:
	from frappe.utils import print_format

	doc = _customer(name, "write")
	doc.check_permission("print")
	if not hasattr(print_format, "attach_pdf"):
		frappe.throw(_("Attaching a PDF requires a newer version of Frappe"))
	print_format.attach_pdf("Customer", doc.name)


@frappe.whitelist(methods=["GET"])
def overview(name: str, period: str = "Current Fiscal Year", party_type: str = "Customer") -> dict[str, Any]:
	if party_type == "Supplier":
		from erpnext.buying.doctype.supplier import supplier_overview

		_party(name, party_type)
		company = get_default_company()
		if company not in supplier_overview.get_supplier_companies(name):
			return {"empty": True}
		return supplier_overview.get_supplier_overview(name, company, period)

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
def receivables(name: str, party_type: str = "Customer") -> dict[str, Any] | None:
	if party_type == "Supplier":
		from erpnext.buying.doctype.supplier import supplier_overview

		_party(name, party_type)
		company = get_default_company()
		return supplier_overview.get_supplier_payables(name, company)

	from erpnext.selling.doctype.customer.customer_overview import get_customer_receivables

	_customer(name)
	return get_customer_receivables(name, get_default_company())


@frappe.whitelist(methods=["GET"])
def transactions(name: str, kind: str = "All", limit: int = 20, party_type: str = "Customer") -> list:
	if party_type == "Supplier":
		from erpnext.buying.doctype.supplier import supplier_overview

		_party(name, party_type)
		company = get_default_company()
		return supplier_overview.get_supplier_transactions(name, company, kind, max(1, min(limit, 100)))

	from erpnext.selling.doctype.customer.customer_overview import get_customer_transactions

	_customer(name)
	return get_customer_transactions(name, get_default_company(), kind, max(1, min(limit, 100)))


@frappe.whitelist(methods=["GET"])
def items(name: str, party_type: str = "Customer") -> dict[str, Any]:
	from erpnext.selling.doctype.party_specific_item.party_specific_item import (
		get_frequently_ordered_items,
		get_party_specific_items,
	)

	doc = _party(name, party_type)
	write = doc.has_permission("write")
	return {
		"frequent": get_frequently_ordered_items(party_type, name)
		if frappe.has_permission("Purchase Order" if party_type == "Supplier" else "Sales Order")
		and frappe.has_permission("Item")
		else None,
		"rules": get_party_specific_items(party_type, name)
		if frappe.has_permission("Party Specific Item")
		else None,
		"create": write and frappe.has_permission("Party Specific Item", "create"),
		"remove": write and frappe.has_permission("Party Specific Item", "delete"),
	}


@frappe.whitelist(methods=["POST"])
def change_item(
	name: str, kind: str = "", value: str = "", remove: str = "", party_type: str = "Customer"
) -> None:
	_party(name, party_type, "write")
	if remove:
		rule = frappe.get_doc("Party Specific Item", remove)
		if rule.party_type != party_type or rule.party != name:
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
			"party_type": party_type,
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
	from frappe.utils import print_format

	require_login()
	require_company_entitlement()
	frappe.has_permission("Customer", "read", throw=True)
	settings = frappe.get_cached_doc("Selling Settings")
	return {
		"can_link": _can_link(),
		"attach_pdf": hasattr(print_format, "attach_pdf"),
		"series": settings.cust_master_name == "Naming Series",
		"series_new_only": frappe.get_meta("Customer").naming_rule == 'By "Naming Series" field',
		"admin": frappe.session.user == "Administrator",
		"developer": bool(frappe.conf.developer_mode and frappe.session.user == "Administrator"),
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


@frappe.whitelist(methods=["GET", "POST"])
def activity(name: str, limit: int = 30, cursor: dict[str, int] | None = None) -> dict[str, Any]:
	import frappe.share
	from frappe.core.doctype.comment.comment import get_document_comments
	from frappe.desk.form.document_follow import is_document_followed
	from frappe.desk.form.load import (
		get_assignments,
		get_communication_data,
		get_milestones,
		get_view_logs,
	)

	from taxmate.api.party_links import _plain
	from taxmate.api.resource import _field_labels, _shape_version

	doc = _customer(name)
	user = frappe.session.user
	limit = min(max(limit, 1), 200)
	# Merge newest-first streams. Only advance a source by the rows actually shown.
	start = {
		key: max(0, (cursor or {}).get(key, 0))
		for key in ("comments", "mail", "milestones", "views", "versions", "created")
	}
	events = []
	if not start["created"]:
		events.append(
			{
				"source": "created",
				"by": doc.owner,
				"when": doc.creation,
				"kind": _("Created"),
				"text": doc.name,
			}
		)
	for row in get_document_comments(
		"Customer",
		name,
		fields=["name", "owner", "creation", "content", "comment_type"],
		order_by="creation desc, name desc",
		limit=limit + 1,
		limit_start=start["comments"],
		comment_types=[
			"Comment",
			"Assigned",
			"Assignment Completed",
			"Shared",
			"Unshared",
			"Attachment",
			"Attachment Removed",
			"Created",
			"Edit",
			"Info",
			"Label",
			"Like",
			"Workflow",
		],
	):
		events.append(
			{
				"source": "comments",
				"by": row.owner,
				"when": row.creation,
				"text": _plain(row.content),
				"kind": _(row.comment_type),
				"comment": row.name
				if row.comment_type == "Comment" and user in (row.owner, "Administrator")
				else None,
			}
		)
	for row in get_communication_data("Customer", name, start=start["mail"], limit=limit + 1):
		events.append(
			{
				"source": "mail",
				"by": row.sender_full_name or row.sender,
				"when": row.communication_date or row.creation,
				"kind": _(row.communication_medium or row.communication_type),
				"subject": row.subject,
				"text": _plain(row.content),
				"status": row.delivery_status,
			}
		)
	allowed = set(doc.meta.get_permitted_fieldnames())
	allowed.difference_update(
		df.fieldname for df in doc.meta.fields if df.get("mask") or df.fieldtype == "Password"
	)
	for row in get_milestones("Customer", name, start=start["milestones"], limit=limit + 1):
		events.append(
			{
				"by": row.owner,
				"when": row.creation,
				"source": "milestones",
				"kind": _("Milestone"),
				"text": f"{row.track_field}: {row.value}" if row.track_field in allowed else "",
			}
		)
	for row in get_view_logs(doc)[start["views"] : start["views"] + limit + 1]:
		events.append(
			{"by": row.owner, "when": row.creation, "source": "views", "kind": _("Viewed"), "text": ""}
		)
	labels = _field_labels("Customer")
	versions = (
		frappe.get_all(
			"Version",
			filters={"ref_doctype": "Customer", "docname": name},
			fields=["name", "owner", "creation", "data"],
			order_by="creation desc, name desc",
			limit_start=start["versions"],
			limit=limit + 1,
		)
		if doc.meta.track_changes
		else []
	)
	for row in versions:
		version = _shape_version(row, labels)
		changes = [
			f"{c['label']}: {c['old']} → {c['new']}" for c in version["changed"] if c["field"] in allowed
		]
		for key in ("added", "removed", "row_changed"):
			changes.extend(c["label"] for c in version[key] if c["table"] in allowed)
		events.append(
			{
				"source": "versions",
				"by": version["owner"],
				"when": version["creation"],
				"kind": _("Edited"),
				"text": "\n".join(changes),
			}
		)
	events.sort(key=lambda event: str(event["when"]), reverse=True)
	for event in events[:limit]:
		start[event.pop("source")] += 1
	permissions = {p: doc.has_permission(p) for p in ("write", "delete", "share", "email", "print")}
	permissions["email"] = bool(permissions["email"] and frappe.permissions.is_system_user())
	return {
		"permissions": permissions,
		"comments": events[:limit],
		"delete_comment": bool(frappe.has_permission("Comment", "delete")),
		"cursor": start if len(events) > limit else None,
		"liked": user in (frappe.parse_json(doc.get("_liked_by") or "[]") or []),
		"following": bool(is_document_followed("Customer", name, user)),
		"can_follow": bool(
			doc.meta.track_changes
			and user != "Administrator"
			and frappe.get_cached_value("User", user, "document_follow_notify")
			and frappe.has_permission("Document Follow", "create")
		),
		"tags": [tag for tag in (doc.get("_user_tags") or "").split(",") if tag],
		"assigned": [row.owner for row in get_assignments("Customer", name)],
		"shared": [row.user for row in frappe.share.get_users("Customer", name) if row.user]
		if doc.has_permission("share")
		else [],
	}


@frappe.whitelist(methods=["POST"])
def annotate(
	name: str,
	action: str,
	text: str,
	when: str = "",
	subject: str = "",
	recipient: str = "",
	cc: str = "",
	bcc: str = "",
	copy_self: bool = False,
	comment: str = "",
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
	if action in ("edit", "delete_comment"):
		from frappe.desk.form.utils import update_comment

		row = frappe.get_doc("Comment", comment)
		if (row.reference_doctype, row.reference_name, row.comment_type) != (
			"Customer",
			name,
			"Comment",
		) or frappe.session.user not in (row.owner, "Administrator"):
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		if action == "edit":
			update_comment(comment, content)
		else:
			row.delete()
	elif action == "comment":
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
			cc=cc or None,
			bcc=bcc or None,
			send_me_a_copy=copy_self,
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
def collaborate(
	name: str,
	action: str,
	user: str,
	write: bool = False,
	notify: bool = False,
	description: str = "",
	due: str = "",
	priority: str = "Medium",
	reshare: bool = False,
) -> None:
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
			frappe.share.add("Customer", name, user=user, read=1, write=write, notify=notify, share=reshare)
		else:
			frappe.share.set_permission("Customer", name, user, "read", value=0)
	elif action in ("assign", "unassign"):
		doc.check_permission("write")
		if action == "assign":
			if not frappe.has_permission("Customer", "read", doc=doc, user=user):
				frappe.throw(_("Share the customer with this user first"), frappe.PermissionError)
			from html import escape

			if priority not in ("Low", "Medium", "High"):
				frappe.throw(_("Invalid priority"))
			assign_to.add(
				{
					"doctype": "Customer",
					"name": name,
					"assign_to": [user],
					"description": escape(description),
					"date": due or frappe.utils.today(),
					"priority": priority,
				}
			)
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


@frappe.whitelist(methods=["POST"])
def batch(names: list[str], action: str, value: str = "", field: str = "") -> int:
	"""Check the full selection before applying one atomic Customer operation."""
	from frappe.automation.doctype.assignment_rule.assignment_rule import apply
	from frappe.desk.form import assign_to
	from frappe.desk.form.document_follow import update_follow
	from frappe.desk.like import toggle_like

	require_login()
	if not names or len(names) > 50 or any(not name for name in names):
		frappe.throw(_("Select between 1 and 50 customers"))
	personal = action in ("like", "unlike", "follow", "unfollow")
	docs = [_customer(name, "read" if personal else "write") for name in dict.fromkeys(names)]
	for doc in docs:
		if action in ("like", "unlike"):
			toggle_like("Customer", doc.name, "Yes" if action == "like" else "No")
		elif action in ("follow", "unfollow"):
			if action == "follow" and not update_follow("Customer", doc.name, True):
				frappe.throw(_("Enable document following in your user settings"))
			if action == "unfollow":
				update_follow("Customer", doc.name, False)
		elif action == "tag":
			annotate(doc.name, "tag", value)
		elif action == "assign":
			collaborate(doc.name, "assign", value)
		elif action == "clear":
			assign_to.clear("Customer", doc.name)
		elif action == "rule":
			apply(doc=doc)
		elif action == "edit":
			if field not in BATCH_FIELDS:
				frappe.throw(_("Invalid field"))
			df = doc.meta.get_field(field)
			if (
				not df
				or df.hidden
				or df.read_only
				or field not in doc.meta.get_permitted_fieldnames(permission_type="write")
			):
				frappe.throw(_("Not permitted"), frappe.PermissionError)
			if df.fieldtype == "Link" and value:
				_refuse_outside_active_company(df.options, value)
				frappe.get_doc(df.options, value).check_permission("read")
			if df.fieldtype == "Check" and value not in ("0", "1"):
				frappe.throw(_("Invalid value"))
			doc.set(field, value)
			doc.save()
		else:
			frappe.throw(_("Invalid action"))
	return len(docs)


@frappe.whitelist(methods=["POST"])
def change_link(name: str, doctype: str, target: str, action: str, modified: str) -> None:
	"""Apply a Desk card action to one existing Customer relationship."""
	from frappe.contacts.address_and_contact import remove_link

	doc = _customer(name, "write")
	if doctype not in ("Address", "Contact") or not target or not doc.is_linked_to_self(doctype, target):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if str(doc.modified) != modified:
		frappe.throw(_("Customer has changed. Reload and try again."))
	_refuse_outside_active_company(doctype, target)
	frappe.get_doc(doctype, target).check_permission("read")
	field = "customer_primary_address" if doctype == "Address" else "customer_primary_contact"
	if field not in doc.meta.get_permitted_fieldnames(permission_type="write"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if action == "unlink":
		remove_link(doctype, target, "Customer", name)
		return
	if action == "unset" and doc.get(field) == target:
		doc.set(field, None)
		for df in doc.meta.fields:
			if df.fetch_from and df.fetch_from.split(".")[0] == field:
				doc.set(df.fieldname, None)
	elif action == "primary":
		doc.set(field, target)
	else:
		frappe.throw(_("Invalid action"))
	doc.save()
