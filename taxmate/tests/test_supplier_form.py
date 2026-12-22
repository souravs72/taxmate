# Copyright (c) 2026, Ascra Technologies and contributors
# For license information, please see license.txt

"""The SPA Supplier form against Desk: same tabs and fields, and its create payload saves.

Callers: bench run-tests. Exercises taxmate.api.form_layout.get and
taxmate.api.resource.insert with the payload SupplierForm.tsx sends for a new
supplier with a printed address and contact (Desk quick entry).
"""

from __future__ import annotations

import frappe
from frappe.tests import IntegrationTestCase

from taxmate.api import form_layout, resource
from taxmate.utils.company import get_default_company

_LAYOUT_ONLY = {"Section Break", "Column Break", "Tab Break", "HTML", "Button", "Fold", "Heading"}


def _layout_fields(out: dict) -> set[str]:
	return {
		field["fieldname"]
		for tab in out["tabs"]
		for sec in tab.get("sections") or []
		for col in sec.get("columns") or []
		for field in col
	}


class TestSupplierFormParity(IntegrationTestCase):
	def test_tabs_follow_desk_tab_breaks_in_order(self):
		meta = frappe.get_meta("Supplier")
		desk = [frappe._(df.label) for df in meta.fields if df.fieldtype == "Tab Break" and not df.hidden]
		out = form_layout.get("Supplier")
		spa = [t["label"] for t in out["tabs"] if t["id"] != "__details"]
		# The SPA may drop a tab that has no visible fields; it never adds or reorders one.
		self.assertEqual(spa, [label for label in desk if label in spa])
		self.assertTrue(spa)

	def test_every_visible_desk_field_is_on_the_form(self):
		meta = frappe.get_meta("Supplier")
		desk = {
			df.fieldname
			for df in meta.fields
			if df.fieldname
			and not df.hidden
			and df.fieldtype not in _LAYOUT_ONLY
			and (df.permlevel or 0) in set(meta.get_permlevel_access("read")) | {0}
		}
		layout = form_layout.get("Supplier")
		self.assertEqual(desk, _layout_fields(layout))

	def test_mandatory_flags_match_desk(self):
		meta = frappe.get_meta("Supplier")
		out = form_layout.get("Supplier")
		by_name = {
			field["fieldname"]: field
			for tab in out["tabs"]
			for sec in tab.get("sections") or []
			for col in sec.get("columns") or []
			for field in col
		}
		for df in meta.fields:
			if df.reqd and df.fieldname in by_name:
				self.assertEqual(by_name[df.fieldname]["reqd"], 1, df.fieldname)


class TestSupplierFormCreate(IntegrationTestCase):
	def setUp(self):
		self.company = get_default_company()
		if not self.company:
			self.skipTest("UAE demo company not installed")
		self.group = frappe.db.get_value("Supplier Group", {"is_group": 0}, "name")
		if not self.group:
			self.skipTest("no leaf Supplier Group")

	def test_new_supplier_with_address_and_contact_saves_like_quick_entry(self):
		name = "TM SPA Form Test Supplier"
		doc = resource.insert(
			{
				"doctype": "Supplier",
				"supplier_name": name,
				"supplier_group": self.group,
				"supplier_type": "Company",
				"custom_company": self.company,
				"address_line1": "Shop 4, Al Rigga Road",
				"city": "Dubai",
				"state": "Dubai",
				"country": "United Arab Emirates",
				"email_id": "accounts@spa-form-test.example",
				"mobile_no": "+971501234567",
			}
		)
		supplier = frappe.get_doc("Supplier", doc["name"] if isinstance(doc, dict) else doc.name)
		self.assertEqual(supplier.custom_company, self.company)
		self.assertTrue(supplier.supplier_primary_address)
		address = frappe.get_doc("Address", supplier.supplier_primary_address)
		self.assertEqual(address.custom_company, self.company)
		if address.meta.has_field("emirate"):
			self.assertEqual(address.emirate, "Dubai")
		self.assertTrue(supplier.supplier_primary_contact)
		contact = frappe.get_doc("Contact", supplier.supplier_primary_contact)
		self.assertEqual(contact.custom_company, self.company)
