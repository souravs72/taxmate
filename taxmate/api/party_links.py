"""Addresses and contacts linked to a party, as Desk's "Address & Contact" tab shows them.

Callers: frontend components/PartyAddressContact.tsx via METHOD.partyAddressContact.
Uses frappe.contacts.address_and_contact.load_address_and_contact, the same
loader Desk's Supplier/Customer onload calls; it lists with the user's permissions.
"""

from __future__ import annotations

import re
from typing import Any

import frappe
from frappe import _

from taxmate.api.resource import _refuse_outside_active_company, assert_allowed_doctype, require_login

_PARTIES = frozenset({"Supplier", "Customer"})


def _plain(html: str | None) -> str:
	"""Address display as plain lines; the SPA never injects HTML."""
	text = re.sub(r"<br\s*/?>", "\n", str(html or ""), flags=re.IGNORECASE)
	text = frappe.utils.strip_html_tags(text)
	return "\n".join(line.strip() for line in text.splitlines() if line.strip())


@frappe.whitelist(methods=["GET"])
def get(doctype: str, name: str) -> dict[str, Any]:
	require_login()
	if not isinstance(doctype, str) or not isinstance(name, str) or not name:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if doctype not in _PARTIES:
		frappe.throw(_("Addresses are listed for suppliers and customers only"), frappe.ValidationError)
	assert_allowed_doctype(doctype)
	if doctype == "Customer":
		_refuse_outside_active_company(doctype, name)
	# One answer for missing and forbidden, so names of other tenants' parties are not confirmed.
	if not frappe.db.exists(doctype, name) or not frappe.has_permission(doctype, "read", doc=name):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	doc = frappe.get_doc(doctype, name)
	from frappe.contacts.address_and_contact import load_address_and_contact

	load_address_and_contact(doc)
	onload = doc.get("__onload") or {}
	addresses = [
		{
			"name": row.get("name"),
			"address_title": row.get("address_title"),
			"address_type": row.get("address_type"),
			"display": _plain(row.get("display")),
			"is_primary_address": int(doc.customer_primary_address == row.get("name"))
			if doctype == "Customer"
			else row.get("is_primary_address"),
			"is_shipping_address": row.get("is_shipping_address"),
		}
		for row in onload.get("addr_list") or []
	]
	contacts = [
		{
			"name": row.get("name"),
			"full_name": " ".join(p for p in (row.get("first_name"), row.get("last_name")) if p),
			"email_id": row.get("email_id"),
			"phone": row.get("phone"),
			"mobile_no": row.get("mobile_no"),
			"is_primary_contact": int(doc.customer_primary_contact == row.get("name"))
			if doctype == "Customer"
			else row.get("is_primary_contact"),
		}
		for row in onload.get("contact_list") or []
	]
	if doctype == "Customer":
		addresses.sort(key=lambda row: not row["is_primary_address"])
		contacts.sort(key=lambda row: not row["is_primary_contact"])
	return {"addresses": addresses, "contacts": contacts}
