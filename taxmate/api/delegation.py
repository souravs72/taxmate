"""Owner-controlled limits and immutable access history."""

import frappe
from frappe import _

from taxmate.api.users import _require_owner
from taxmate.setup.access import client_role
from taxmate.setup.access_rules import OPERATIONS
from taxmate.setup.approval import CATEGORIES, delegated, limit_value
from taxmate.setup.channels import deny
from taxmate.utils.company import get_default_company

EVENT = "TaxMate Access Event"


def record(company, kind, details):
	frappe.get_doc(
		doctype=EVENT,
		company=company,
		event_type=kind,
		actor=frappe.session.user,
		details=frappe.as_json(details),
	).insert(ignore_permissions=True)


def latest(company, lock=False):
	rows = frappe.db.get_values(
		EVENT,
		filters={"company": company, "event_type": "Limits"},
		fieldname=["name", "details"],
		order_by="creation desc",
		limit=1,
		as_dict=True,
		for_update=lock,
	)
	if not rows:
		return {"revision": "", "limits": dict.fromkeys(CATEGORIES, "0")}
	return {"revision": rows[0].name, "limits": frappe.parse_json(rows[0].details)}


@frappe.whitelist(methods=["GET"])
def get_limits(company: str) -> dict:
	_require_owner()
	if company != get_default_company():
		deny()
	return latest(company)


@frappe.whitelist(methods=["POST"])
def set_limits(company: str, revision: str, sales: str, purchases: str, stock: str) -> dict:
	_require_owner()
	if company != get_default_company():
		deny()
	frappe.db.get_value("Company", company, "name", for_update=True)
	if latest(company, True)["revision"] != revision:
		frappe.throw(_("Limits changed. Reload the team page."), frappe.TimestampMismatchError)
	try:
		values = {
			key: limit_value(value) for key, value in zip(CATEGORIES, (sales, purchases, stock), strict=True)
		}
	except ValueError:
		frappe.throw(_("Enter non-negative amounts with at most two decimal places."))
	record(company, "Limits", values)
	return latest(company, True)


def before_submit(doc, method=None):
	if doc.doctype not in OPERATIONS or client_role(frappe.session.user) != "manager":
		return
	if doc.company != get_default_company() or not delegated(
		doc.doctype, doc, latest(doc.company, True)["limits"]
	):
		frappe.throw(
			_("Owner approval required. This document exceeds your limit or lacks a verified value."),
			frappe.PermissionError,
		)
