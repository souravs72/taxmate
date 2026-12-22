"""Server checks for access that outlives a single form request."""

import frappe
from frappe import _

from taxmate.setup.access import client_role
from taxmate.setup.company_owner import is_app_provider
from taxmate.utils.company import can_use_company, get_default_company


def deny():
	frappe.throw(
		_("Access changed. Reload TaxMate and select an authorized company."), frappe.PermissionError
	)


def grant_id(company, user=None):
	"""Removing and recreating a grant must invalidate work from the previous assignment."""
	user = user or frappe.session.user
	if not company or not frappe.db.get_value("User", user, "enabled"):
		deny()
	if is_app_provider(user):
		return "operator"
	role = client_role(user)
	if not role or role == "conflict" or not can_use_company(company, user):
		deny()
	key = frappe.db.get_value(
		"User Permission",
		{"user": user, "allow": "Company", "for_value": company, "apply_to_all_doctypes": 1},
		"name",
	)
	if not key:
		deny()
	return f"{role}/{key}"


def check_binding(company, user, grant):
	if user != frappe.session.user or company != get_default_company() or grant != grant_id(company, user):
		deny()


# Frappe's report/export endpoints can queue delivery outside the SPA.
# Client users go through TaxMate's scoped report and CSV controls instead.
NATIVE = frozenset(
	{
		"frappe.desk.reportview.export_query",
		"frappe.desk.query_report.export_query",
		"frappe.desk.query_report.run",
		"frappe.core.doctype.data_export.exporter.export_data",
		"frappe.core.doctype.data_import.data_import.download_template",
		"frappe.core.doctype.prepared_report.prepared_report.download_attachment",
	}
)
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


def visible_actions() -> frozenset[str] | None:
	"""None preserves native provider controls. Never cache grants across requests."""
	from taxmate.billing.entitlement import company_may_access
	from taxmate.setup.action_rules import allowed_actions

	user = frappe.session.user
	if is_app_provider(user):
		return None
	company = get_default_company()
	return allowed_actions(client_role(user), bool(company), bool(company and company_may_access(company)))


def _guard_action(method: str, role: str | None) -> None:
	from taxmate.api import action_methods
	from taxmate.setup.action_rules import PERSONAL, ROLE_ACTIONS

	action = action_methods().get(method)
	if not action or (not role and is_app_provider()):
		return
	if action in PERSONAL and action in ROLE_ACTIONS.get(role, ()):
		return
	allowed = visible_actions()
	if allowed is not None and action not in allowed:
		deny()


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
	from taxmate.setup.spa_roles import ASSIGNMENT_ROLE

	if ASSIGNMENT_ROLE in frappe.get_roles(user):
		if (path.startswith("/api/") or method) and method not in (
			"frappe.auth.get_logged_user",
			"logout",
			"frappe.handler.logout",
			"taxmate.api.get_session",
			"taxmate.api.assignments.get_assignment",
			"taxmate.api.assignments.assign_accountant",
		):
			deny()
		return
	if not isinstance(method, str):
		deny()
	role = client_role(user)
	if method.startswith("taxmate."):
		_guard_action(method, role)
	if not role:
		return
	if method in NATIVE:
		deny()
	if method.startswith("frappe.flow."):
		from taxmate.api.client_support import available, check_session

		action = (
			method.removeprefix(FLOW) if method.startswith(FLOW) else method.removeprefix("frappe.flow.api.")
		)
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


def flow_document(doc, user):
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
	return True


def job_context(company):
	user = frappe.session.user
	return {"actor": user, "grant": grant_id(company, user), "company": company}


def check_job(context, company):
	from taxmate.billing.entitlement import require_company_entitlement

	if not context or context.get("company") != company:
		deny()
	check_binding(company, context.get("actor"), context.get("grant"))
	require_company_entitlement(company)


def before_job(method, kwargs, transaction_type=None):
	if method == "frappe.desk.query_report.run_export_query_job":
		recipient = kwargs.get("user_email")
	elif method == "frappe.core.doctype.prepared_report.prepared_report.generate_report":
		report = kwargs.get("prepared_report")
		if not isinstance(report, str) or not report:
			deny()
		recipient = frappe.db.get_value("Prepared Report", report, "owner")
	else:
		return
	# A worker may run as Administrator on behalf of the original requester.
	if not recipient or client_role(frappe.session.user) or client_role(recipient):
		deny()


def may_download(file, user):
	"""File ownership cannot substitute for a current grant on the attached record."""
	if not file.is_private or not client_role(user):
		return True
	company = get_default_company(user)
	if not company:
		return False
	dt, name = file.attached_to_doctype, file.attached_to_name
	if not dt and not name:
		return file.owner == user
	if not dt or not name or dt in ("File", "Prepared Report", "Report", "Data Export"):
		return False
	if dt.startswith("UAE "):
		from taxmate.billing.entitlement import company_may_access

		if not company_may_access(company, user):
			return False
	if dt == "Company" and name != company:
		return False
	return bool(frappe.has_permission(dt, "read", doc=name, user=user))


class ScopedFile:
	def is_downloadable(self):
		return may_download(self, frappe.session.user) and super().is_downloadable()
