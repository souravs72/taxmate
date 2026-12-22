"""App-level permission for the TaxMate website SPA and apps screen."""

from __future__ import annotations

import frappe


def has_app_permission() -> bool:
	"""True when the signed-in user may open the TaxMate SPA.

	Guests are sent to /login from ``www/taxmate.py``. This check is for
	website users and desk users who have no books access.
	"""
	if frappe.session.user in (None, "Guest"):
		return False
	from taxmate.api.assignments import delegated_companies
	from taxmate.setup.access import client_role, company_grants
	from taxmate.setup.company_owner import is_app_provider

	user = frappe.session.user

	if is_app_provider(user) or delegated_companies(user):
		return True
	return client_role(user) not in (None, "conflict") and bool(company_grants(user))
