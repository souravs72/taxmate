"""Company and document permissions for ERPNext evidence linked to VAT records."""

from __future__ import annotations

import frappe
from frappe import _


def require_source(doctype: str, name: str, company: str, fields: tuple[str, ...] = ()):
	"""Use the same error for absent, cross-company and unreadable records."""
	row = None
	if name and company:
		row = frappe.db.get_value(
			doctype, {"name": name, "company": company}, ["name", *fields], as_dict=True
		)
	if not row or not frappe.has_permission(doctype, "read", doc=row.name):
		frappe.throw(_("Select a source document you can read for this company."), frappe.PermissionError)
	return row
