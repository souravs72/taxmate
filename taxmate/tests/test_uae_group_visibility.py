"""VAT group list filters must account for child-company permissions."""

import unittest
from unittest.mock import patch

import frappe

from taxmate.api import resource
from taxmate.uae import permissions


class TestGroupVisibility(unittest.TestCase):
	def test_group_members_use_grants_while_representative_uses_switcher(self):
		with (
			patch.object(permissions, "allowed", return_value=True),
			patch.object(frappe, "get_roles", return_value=["Accounts Manager"]),
			patch.object(permissions, "_user_companies", return_value=["First", "Second"]),
			patch.object(permissions, "_companies_for_query", return_value=["First"]),
		):
			condition = permissions.get_permission_query_conditions("test@example.org", "UAE VAT Group")
		self.assertIn("representative_company` in ('First')", condition)
		self.assertIn("not exists", condition)
		self.assertIn("member_row.parent = `tabUAE VAT Group`.name", condition)
		self.assertIn("member_row.company not in ('First', 'Second')", condition)

	def test_invisible_group_does_not_load_child_company_names(self):
		with (
			patch.object(resource, "require_login"),
			patch.object(resource, "require_company_entitlement"),
			patch.object(resource, "assert_allowed_doctype"),
			patch.object(resource, "_adopt_active_company_for_doc"),
			patch.object(resource, "_refuse_outside_active_company"),
			patch.object(frappe, "get_list", return_value=[]),
			patch.object(resource, "client_get") as load,
			self.assertRaises(frappe.PermissionError),
		):
			resource.get("UAE VAT Group", "VG-restricted")
		load.assert_not_called()
