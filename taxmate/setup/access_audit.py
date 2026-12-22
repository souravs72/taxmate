"""Read-only bench inventory for the platform team. Never infer or create assignments."""

import frappe

from taxmate.setup.access import CA_FIELD, OWNER_FIELD, client_role, company_grants, principals
from taxmate.setup.company_owner import is_app_provider
from taxmate.setup.spa_roles import ALL_MARKER_ROLE_NAMES


def exceptions():
	if not is_app_provider():
		raise frappe.PermissionError
	issues = []
	platform = frappe.db.get_single_value("TaxMate Settings", "platform_company")
	for company in frappe.get_all("Company", fields=["name", CA_FIELD, OWNER_FIELD]):
		if company.name == platform:
			continue
		for role, key in (("owner", OWNER_FIELD), ("accountant", CA_FIELD)):
			holders = principals(company.name, role)
			user = company.get(key)
			if not user:
				reason = "unconfirmed" if len(holders) == 1 else "missing" if not holders else "conflict"
			elif holders != {user} or company.name not in company_grants(user):
				reason = "inconsistent"
			elif not frappe.db.get_value("User", user, "enabled"):
				reason = "disabled"
			else:
				continue
			issues.append({"company": company.name, "role": role, "reason": reason})
	users = frappe.get_all(
		"Has Role",
		filters={"parenttype": "User", "role": ["in", list(ALL_MARKER_ROLE_NAMES)]},
		pluck="parent",
	)
	for user in sorted(set(users) - {"Administrator", "Guest"}):
		role = client_role(user)
		if role == "conflict" or not company_grants(user):
			issues.append(
				{
					"user": user,
					"role": role,
					"reason": "mixed roles" if role == "conflict" else "no valid grant",
				}
			)
	return issues
