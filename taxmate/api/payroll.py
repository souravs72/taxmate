"""Payroll Entry actions for TaxMate SPA.

Provides clean endpoints to populate employees and generate salary slips.
"""

from __future__ import annotations

import frappe
from frappe import _

from taxmate.api.resource import require_login


@frappe.whitelist()
def fill_employee_details(payroll_entry: str) -> dict:
	require_login()
	doc = frappe.get_doc("Payroll Entry", payroll_entry)
	doc.check_permission("write")
	doc.fill_employee_details()
	doc.save()
	return doc.as_dict()


@frappe.whitelist()
def create_salary_slips(payroll_entry: str) -> dict:
	require_login()
	doc = frappe.get_doc("Payroll Entry", payroll_entry)
	doc.check_permission("write")
	if doc.docstatus == 0:
		doc.submit()
	return doc.as_dict()
