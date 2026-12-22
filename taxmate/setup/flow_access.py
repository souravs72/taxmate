"""Keep TaxMate client Flow sessions bound to the current company permission."""

import frappe
from frappe import _

from taxmate.setup.company_owner import is_app_provider
from taxmate.setup.spa_roles import spa_roles_of
from taxmate.utils.company import can_use_company, get_default_company


def restricted():
	return bool(frappe.conf.get("taxmate_support_flow_model") and spa_roles_of())


def deny():
	frappe.throw(
		_("Access changed. Reload TaxMate and select an authorized company."), frappe.PermissionError
	)


def grant_id(company):
	user = frappe.session.user
	if not company or not frappe.db.get_value("User", user, "enabled"):
		deny()
	if is_app_provider(user):
		return "operator"
	roles = spa_roles_of()
	if not can_use_company(company) or not {"owner", "accountant"}.intersection(roles):
		deny()
	key = frappe.db.get_value(
		"User Permission",
		{"user": user, "allow": "Company", "for_value": company, "apply_to_all_doctypes": 1},
		"name",
	)
	if not key:
		deny()
	return "/".join([*roles, key])


FLOW = "frappe.flow.api.api."
FLOW_READ = {"boot", "is_enabled", "list_sessions", "set_prefs"}
FLOW_SESSION = {
	"session",
	"entries",
	"run",
	"resume",
	"abort",
	"cancel_pending",
	"rewind",
	"compact",
	"skills",
	"sync_session",
	"set_title",
	"delete_session",
	"screen_result",
	"list_shares",
}


def guard_request():
	"""Run after authentication, including token authentication."""
	user = frappe.session.user
	request = getattr(frappe.local, "request", None)
	if not request or user in ("Guest", "Administrator"):
		return
	path = request.path.rstrip("/")
	method = (
		path.rsplit("/method/", 1)[-1].strip("/") if "/method/" in path else frappe.form_dict.get("cmd", "")
	)
	if not isinstance(method, str) or not method.startswith("frappe.flow.") or not restricted():
		return
	from taxmate.api.client_support import available, check_session

	action = method.removeprefix(FLOW) if method.startswith(FLOW) else method.removeprefix("frappe.flow.api.")
	if not available(get_default_company()):
		deny()
	if action == "skills" and not frappe.form_dict.get("session"):
		from taxmate.api.client_support import _agent, _check_access

		agent = _agent()
		_check_access(get_default_company(), agent)
		frappe.form_dict["agent"] = agent
		return
	if action in FLOW_READ:
		return
	if action not in FLOW_SESSION:
		deny()
	check_session(frappe.form_dict.get("session"))


def hide_unfiltered_history(user=None, **kwargs):
	if restricted():
		return "1=0"


def flow_document(doc, user=None, **kwargs):
	if not restricted():
		return None
	user = user or frappe.session.user
	session = doc.name if doc.doctype == "Flow Session" else doc.get("session")
	if doc.doctype == "Flow Session" and doc.is_new():
		from taxmate.api.client_support import AGENT, OWNER

		return doc.agent in (AGENT, OWNER) and user == frappe.session.user
	if not session or user != frappe.session.user:
		return False
	from taxmate.api.client_support import check_session

	try:
		check_session(session)
	except frappe.PermissionError:
		return False
	return None
