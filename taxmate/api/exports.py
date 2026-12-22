"""Validate the exact company set at CSV download time."""

import frappe

from taxmate.api.resource import require_login
from taxmate.billing.entitlement import require_company_entitlement
from taxmate.setup.channels import deny, grant_id
from taxmate.setup.spa_roles import require_spa_role
from taxmate.utils.company import get_default_company


@frappe.whitelist(methods=["POST"])
def authorize(kind: str, companies: list[str], report: str = "") -> bool:
	require_login()
	if kind not in ("customers", "report", "portfolio") or not companies:
		deny()
	if kind == "portfolio":
		require_spa_role("accountant")
	else:
		require_spa_role("owner", "accountant")
		if companies != [get_default_company()]:
			deny()
	for company in set(companies):
		grant_id(company)
		require_company_entitlement(company)
	if kind == "customers":
		frappe.has_permission("Customer", "export", throw=True)
	if kind == "report":
		from frappe.desk.query_report import get_report_doc

		from taxmate.api.reports import assert_allowed_report

		assert_allowed_report(report)
		ref = get_report_doc(report).ref_doctype
		if not ref:
			deny()
		frappe.has_permission(ref, "export", throw=True)
	return True
