from datetime import date
from unittest import TestCase
from unittest.mock import patch

import frappe

from taxmate.api.resource import _check_register_write
from taxmate.uae_compliance.utils.deadlines import esr_reporting_ended


class TestUaeRegisters(TestCase):
	def test_reporting_cutoff(self):
		self.assertFalse(esr_reporting_ended(date(2022, 12, 31)))
		self.assertTrue(esr_reporting_ended(date(2023, 1, 1)))

	def test_generated_registers(self):
		with patch("taxmate.api.resource.frappe.throw", side_effect=frappe.PermissionError):
			for dt in ("UAE E-Invoice Log", "UAE Late Filing Notice"):
				with self.assertRaises(frappe.PermissionError):
					_check_register_write(dt)
			_check_register_write("UAE UBO Register")
