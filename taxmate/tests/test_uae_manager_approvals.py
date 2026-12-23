"""Manager approvals must survive role setup without granting financial postings."""

import unittest
from unittest.mock import patch

import frappe

from taxmate.setup.manager import OPERATIONS, manager_allows
from taxmate.setup.spa_roles import _perm_values, spa_roles_of
from taxmate.uae import permissions
from taxmate.uae.register_access import OPERATIONS as REGISTERS


class TestManagerApprovals(unittest.TestCase):
	def test_marker_only(self):
		with patch.object(frappe, "get_roles", return_value=["TaxMate Manager"]):
			self.assertEqual(spa_roles_of("manager@example.com"), ["manager"])

	def test_grants(self):
		self.assertEqual(len(OPERATIONS), 10)
		for dt in OPERATIONS:
			flags = _perm_values("manager", dt)
			self.assertEqual(
				{k for k, v in flags.items() if v}, {"select", "read", "write", "create", "submit"}
			)
		for dt in REGISTERS:
			flags = _perm_values("manager", dt)
			self.assertEqual({k for k, v in flags.items() if v}, {"select", "read"})
		for dt in ("Sales Invoice", "Purchase Invoice"):
			self.assertTrue(manager_allows(dt, "write"))
			self.assertFalse(manager_allows(dt, "submit"))
		for dt in (
			"Payment Entry",
			"Journal Entry",
			"UAE VAT 201 Filing Log",
			"UAE CT Filing Log",
			"Unknown",
		):
			self.assertFalse(any(_perm_values("manager", dt).values()))

	@patch.object(frappe, "get_roles", return_value=["TaxMate Manager"])
	@patch("frappe.db.exists", return_value=True)
	@patch.object(frappe, "get_all")
	def test_single_company(self, rows, *_):
		with patch.object(permissions, "_companies_for_query", return_value=["First"]):
			for dt in OPERATIONS:
				for grants in ([], ["Other"], ["First", "Other"], ["First"]):
					rows.return_value = grants
					doc = frappe._dict(doctype=dt, company="First")
					for action in ("submit", "cancel", "amend", "delete", "share"):
						self.assertEqual(
							permissions.has_permission(doc, action, "manager@example.com"),
							action == "submit" and grants == ["First"],
						)

	def test_unauthorized_submissions(self):
		for role, dt in (("TaxMate Accounts User", "Quotation"), ("TaxMate Manager", "Journal Entry")):
			with patch.object(frappe, "get_roles", return_value=[role]):
				doc = frappe._dict(doctype=dt, company="First")
				self.assertFalse(permissions.has_permission(doc, "submit", "employee@example.com"))
