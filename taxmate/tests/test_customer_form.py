"""Customer form checks against the installed site metadata and controllers."""

import frappe
from frappe.tests import IntegrationTestCase

from taxmate.api import customer, form_layout, resource
from taxmate.utils.company import get_default_company


class TestCustomerForm(IntegrationTestCase):
	def test_layout_matches_customer(self):
		meta = frappe.get_meta("Customer")
		tabs = form_layout.get("Customer")["tabs"]
		self.assertEqual(
			[t["id"] for t in tabs],
			[df.fieldname for df in meta.fields if df.fieldtype == "Tab Break" and not df.hidden],
		)
		fields = {
			f["fieldname"]: f
			for tab in tabs
			for section in tab["sections"]
			for col in section["columns"]
			for f in col
		}
		self.assertEqual(
			set(fields),
			{
				df.fieldname
				for df in meta.fields
				if not df.hidden and df.fieldtype not in form_layout._LAYOUT_ONLY
			},
		)
		for key in ("customer_group", "territory"):
			self.assertEqual(fields[key]["link_filters"], {"is_group": 0})
		self.assertEqual(fields["represents_company"]["mandatory_depends_on"], "is_internal_customer")
		self.assertEqual(
			[c["fieldname"] for c in fields["sales_team"]["columns"]],
			["sales_person", "allocated_percentage", "commission_rate"],
		)

	def test_quick_entry_and_edit(self):
		company = get_default_company()
		if not company:
			self.skipTest("Requires an active company")
		for quick in (False, True):
			with self.subTest(quick=quick):
				payload = {
					"doctype": "Customer",
					"custom_company": company,
					"customer_type": "Company",
					"customer_name": "TM Customer QA " + frappe.generate_hash(length=10),
				}
				if quick:
					payload.update(
						address_line1="QA street",
						city="Dubai",
						state="Dubai",
						country="United Arab Emirates",
						email_id="qa@example.invalid",
						mobile_no="+971501234567",
					)
				name = resource.insert(payload).get("name")
				doc = resource.get("Customer", name)
				linked = {
					key: doc.get(key) for key in ("customer_primary_contact", "customer_primary_address")
				}
				for value in linked.values():
					self.assertEqual(bool(value), quick)
				doc["customer_details"] = "QA edit"
				resource.save(doc)
				updated = resource.get("Customer", name)
				self.assertEqual(updated["customer_details"], "QA edit")
				for key, value in linked.items():
					self.assertEqual(updated.get(key), value)
					self.assertFalse(customer.duplicate(name).get(key))

	def test_outside_active_company(self):
		other = frappe.db.get_value("Customer", {"custom_company": ["!=", get_default_company()]}, "name")
		if not other:
			self.skipTest("Requires customers in two companies")
		for method in (
			customer.activity,
			customer.duplicate,
			customer.overview,
			customer.items,
			customer.transactions,
			customer.receivables,
		):
			with self.subTest(method=method.__name__), self.assertRaises(frappe.PermissionError):
				method(other)

	def test_restricted_link_lookup(self):
		with self.assertRaises(frappe.PermissionError):
			customer.lookup("User Permission")
