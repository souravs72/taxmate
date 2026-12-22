"""The Banking module: what the SPA is allowed to reach, and that the fields it writes exist.

Run: bench --site taxmate.site run-tests --app taxmate --module taxmate.tests.test_banking
"""

from __future__ import annotations

import frappe
from frappe.tests.utils import FrappeTestCase

from taxmate.api import catalog_doctypes
from taxmate.api.resource import is_allowed_doctype, search_link
from taxmate.api.settings import get_feature_flags

# Every field the Bank Account form sends. A name that does not exist is
# dropped silently on save, so the form would look fine and store nothing.
BANK_ACCOUNT_FIELDS = [
	"account_name",
	"bank",
	"account",
	"company",
	"is_company_account",
	"is_default",
	"account_type",
	"iban",
	"bank_account_no",
	"branch_code",
	"party_type",
	"party",
	"is_credit_card",
	"disabled",
]

BANK_FIELDS = ["bank_name", "swift_number", "website"]


class TestBankingCatalog(FrappeTestCase):
	def test_bank_is_reachable_from_the_spa(self):
		"""Bank Account linked to a Bank the SPA could neither list nor create."""
		self.assertTrue(is_allowed_doctype("Bank"))
		self.assertIn("Bank", catalog_doctypes())

	def test_bank_account_is_still_reachable(self):
		self.assertTrue(is_allowed_doctype("Bank Account"))

	def test_the_bank_link_field_can_search(self):
		"""LinkField goes through search_link, which refuses anything uncatalogued."""
		rows = search_link("Bank", txt="")
		self.assertIsInstance(rows, list)

	def test_employee_is_searchable_as_party(self):
		"""Bank Account form lets you record an employee's account; search_link must work."""
		self.assertTrue(is_allowed_doctype("Employee"))
		rows = search_link("Employee", txt="")
		self.assertIsInstance(rows, list)

	def test_a_doctype_outside_the_catalog_is_still_refused(self):
		self.assertFalse(is_allowed_doctype("Print Format Field Template"))


class TestWpsIsOptional(FrappeTestCase):
	"""uae_wps is a separate app. Everything about it has to degrade quietly."""

	def setUp(self):
		self.installed = "uae_wps" in frappe.get_installed_apps()

	def test_the_flag_matches_what_is_installed(self):
		self.assertEqual(bool(get_feature_flags().get("enable_wps")), self.installed)

	def test_wps_agent_is_catalogued_only_when_the_app_is_there(self):
		self.assertEqual("WPS Agent" in catalog_doctypes(), self.installed)

	def test_the_wps_agent_field_exists_on_bank_account_when_installed(self):
		"""The form writes wps_agent; the WPS salary file reads it back."""
		if not self.installed:
			self.skipTest("uae_wps is not installed on this site")
		self.assertTrue(frappe.get_meta("Bank Account").has_field("wps_agent"))


class TestTheFieldsTheFormWrites(FrappeTestCase):
	def test_every_bank_account_field_exists(self):
		meta = frappe.get_meta("Bank Account")
		missing = [f for f in BANK_ACCOUNT_FIELDS if not meta.has_field(f)]
		self.assertFalse(missing, f"Bank Account has no such field(s): {missing}")

	def test_every_bank_field_exists(self):
		meta = frappe.get_meta("Bank")
		missing = [f for f in BANK_FIELDS if not meta.has_field(f)]
		self.assertFalse(missing, f"Bank has no such field(s): {missing}")

	def test_bank_is_named_after_its_bank_name(self):
		"""The form disables the name field on edit because of this."""
		self.assertEqual(frappe.get_meta("Bank").autoname, "field:bank_name")

	def test_party_fields_are_a_pair(self):
		meta = frappe.get_meta("Bank Account")
		self.assertTrue(meta.has_field("party_type"))
		self.assertTrue(meta.has_field("party"))

	def test_company_wps_fields_exist(self):
		if "uae_wps" not in frappe.get_installed_apps():
			self.skipTest("Requires UAE WPS")
		meta = frappe.get_meta("Company")
		self.assertTrue(meta.has_field("wps_enabled"))
		self.assertTrue(meta.has_field("mohre_establishment_id"))
		self.assertTrue(meta.has_field("default_wps_bank_account"))

	def test_hrms_and_wps_doctypes_reachable_in_catalog(self):
		for dt in (
			"Employee",
			"Department",
			"Designation",
			"Branch",
			"Leave Application",
			"Attendance",
			"Salary Component",
			"Salary Structure",
			"Payroll Entry",
			"Salary Slip",
			"WPS Salary File",
		):
			if frappe.db.exists("DocType", dt):
				self.assertTrue(is_allowed_doctype(dt), f"{dt} should be allowed")
				self.assertIn(dt, catalog_doctypes(), f"{dt} should be in catalog")


class TestGlobalMasterScoping(FrappeTestCase):
	"""Global masters (Salary Component, Designation, Branch) must never be injected with company filters."""

	def test_global_masters_have_no_company_filter(self):
		from taxmate.api.resource import scope_to_active_company

		for dt in ("Salary Component", "Designation", "Branch"):
			if frappe.db.exists("DocType", dt):
				f, of = scope_to_active_company(dt)
				# Neither filters nor or_filters may contain 'company'
				for item in (f or []) + (of or []):
					if isinstance(item, list | tuple) and len(item) > 0:
						self.assertNotEqual(item[0], "company", f"{dt} must not have company filter")

	def test_salary_component_get_list_does_not_throw(self):
		from taxmate.api.resource import get_list

		if frappe.db.exists("DocType", "Salary Component"):
			# Must execute without DataError: Field not permitted in query: company
			rows = get_list("Salary Component", limit_page_length=5)
			self.assertIsInstance(rows, list)


class TestFormLayoutPruning(FrappeTestCase):
	"""DocTypes starting with Tab Breaks must not have an empty __details tab."""

	def test_first_tab_has_fields(self):
		from taxmate.api.form_layout import get

		for dt in ("Employee", "Payroll Entry", "Salary Component", "Salary Slip", "Bank"):
			if frappe.db.exists("DocType", dt):
				layout = get(dt)
				first_tab = layout["tabs"][0]
				self.assertNotEqual(
					len(first_tab["fields"]), 0, f"{dt} first tab {first_tab['id']} must not be empty"
				)
				if dt == "Employee":
					self.assertEqual(first_tab["label"], "Overview")
				elif dt == "Payroll Entry":
					self.assertEqual(first_tab["label"], "Overview")
				elif dt == "Salary Component":
					self.assertEqual(first_tab["label"], "Overview")


def run():
	import unittest

	suite = unittest.defaultTestLoader.loadTestsFromTestCase(TestBankingCatalog)
	suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(TestWpsIsOptional))
	suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(TestTheFieldsTheFormWrites))
	suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(TestGlobalMasterScoping))
	suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(TestFormLayoutPruning))
	result = unittest.TextTestRunner(verbosity=2).run(suite)
	if not result.wasSuccessful():
		raise SystemExit(1)
	return True
