"""Check actual installation metadata without generating unrelated transaction fixtures."""

import frappe
from frappe.tests import IntegrationTestCase

from taxmate.setup.company_fields import SOFT_CUSTOM_COMPANY, STRICT_CUSTOM_COMPANY


class IntegrationTestTaxMateSettings(IntegrationTestCase):
	def test_company_scope_installed(self):
		self.assertTrue(frappe.get_meta("TaxMate Settings").issingle)
		for dt in STRICT_CUSTOM_COMPANY | SOFT_CUSTOM_COMPANY:
			if frappe.db.exists("DocType", dt):
				field = frappe.get_meta(dt).get_field("custom_company")
				self.assertIsNotNone(field, dt)
				self.assertEqual((field.fieldtype, field.options), ("Link", "Company"))
