"""No database required for the role/action matrix."""

import unittest

from taxmate.setup.access_rules import OPERATIONS, PROVIDER_ONLY, SENSITIVE, STAFF, permits


class TestRoleLimits(unittest.TestCase):
	def test_invalid_identity(self):
		for role in (None, "conflict", "unknown"):
			self.assertFalse(permits(role, "Customer", "read"))

	def test_provider_settings_are_private(self):
		for role in (*STAFF, "accountant", "owner"):
			for dt in PROVIDER_ONLY:
				self.assertFalse(permits(role, dt, "read"))

	def test_operational_workflow(self):
		for dt in OPERATIONS:
			for role in STAFF:
				self.assertTrue(permits(role, dt, "read", submitted=True))
				self.assertEqual(permits(role, dt, "submit"), role == "manager")
				for action in ("write", "create"):
					self.assertEqual(permits(role, dt, action), role != "viewer")
					self.assertFalse(permits(role, dt, action, submitted=True))
				for action in ("cancel", "amend", "delete", "share", "export", "email"):
					self.assertFalse(permits(role, dt, action))

	def test_finance_and_statutory_actions(self):
		for role in STAFF:
			for dt in (*SENSITIVE, "UAE CT Worksheet", "WPS File"):
				self.assertFalse(permits(role, dt, "read"))
			self.assertFalse(permits(role, "Sales Invoice", "submit"))
			self.assertFalse(permits(role, "Journal Entry", "create"))
			self.assertEqual(permits(role, "Sales Invoice", "write"), role != "viewer")
		for role in ("owner", "accountant"):
			self.assertTrue(permits(role, "UAE CT Filing Log", "write"))
			self.assertFalse(permits(role, "Currency", "write"))
			self.assertTrue(permits(role, "Currency", "read"))
			self.assertFalse(permits(role, "IDP Message", "read"))
