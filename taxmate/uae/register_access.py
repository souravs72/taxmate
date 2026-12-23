"""TaxMate register permissions narrow native Frappe grants."""

import frappe
from frappe import _

from taxmate.setup.company_owner import is_app_provider
from taxmate.setup.spa_roles import spa_roles_of

OPERATIONS = {
	"UAE ESR Filing",
	"UAE Bad Debt Relief",
	"UAE Customs Declaration",
	"UAE Capital Goods Adjustment",
}
RESTRICTED = {
	"UAE Capital Goods Record",
	"UAE VAT 201 Filing Log",
	"UAE CT Filing Log",
	"UAE CT Settings",
	"UAE UBO Register",
	"UAE Late Filing Notice",
	"UAE E-Invoice Log",
	"UAE Related Party",
	"UAE VAT Group",
}
PRIVATE = {"UAE Tax Settings", "UAE Client Setup"}


def allowed(doctype, action="read", user=None):
	if doctype not in OPERATIONS and doctype not in RESTRICTED and doctype not in PRIVATE:
		return True
	user = user or frappe.session.user
	if is_app_provider(user):
		return True
	if doctype in PRIVATE:
		return False
	roles = set(spa_roles_of(user))
	if roles in ({"owner"}, {"accountant"}):
		return True
	return (
		bool(roles & {"viewer", "clerk", "manager"})
		and doctype in OPERATIONS
		and action in ("read", "select", "report", None)
	)


def require_register(doctype, action="read"):
	if not allowed(doctype, action):
		frappe.throw(_("You cannot perform this action on this register."), frappe.PermissionError)
