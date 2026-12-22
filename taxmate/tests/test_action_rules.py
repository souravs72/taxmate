"""Keep role ceilings and the HTTP action inventory in sync."""

from unittest import TestCase

from taxmate.api import action_methods, catalog_actions
from taxmate.setup import action_rules as rules


class TestActionRules(TestCase):
	def test_inventory_is_classified_once(self):
		groups = (
			rules.PLATFORM,
			rules.OWNER,
			rules.CA,
			rules.BOOKS,
			rules.APPROVE,
			rules.DRAFT,
			rules.GENERAL,
			rules.STAFF_DASHBOARD,
		)
		classified = set().union(*groups)
		self.assertEqual(len(classified), sum(len(group) for group in groups))
		self.assertEqual(classified, set(action_methods().values()))
		self.assertEqual(len(classified), len(catalog_actions()))
		self.assertEqual(len(classified), len(action_methods()))

	def test_roles_and_recovery(self):
		for role in ("owner", "accountant", "manager", "clerk", "viewer"):
			active = rules.allowed_actions(role, True, True)
			self.assertFalse(active & rules.PLATFORM)
			self.assertEqual("insert" in active, role != "viewer")
			self.assertEqual("submit" in active, role in ("owner", "accountant", "manager"))
			self.assertEqual("print_render" in active, role in ("owner", "accountant"))
			self.assertEqual("get_outstanding_invoices" in active, role != "viewer")
			self.assertEqual("authorize" in active, role in ("owner", "accountant"))
			self.assertEqual("set_limits" in active, role == "owner")
			self.assertEqual("clients_dashboard" in active, role == "accountant")
			self.assertEqual(rules.allowed_actions(role, False, True), rules.PERSONAL)
			self.assertEqual(
				rules.allowed_actions(role, True, False),
				rules.PERSONAL | ({"start_checkout"} if role == "owner" else set()),
			)
		for role in ("conflict", "Guest", "unknown", None):
			self.assertFalse(rules.allowed_actions(role, True, True))

	def test_dispatch_matches_every_client_catalog_entry(self):
		from unittest.mock import patch

		import frappe

		from taxmate.setup import channels

		for role, expected in rules.ROLE_ACTIONS.items():
			with (
				patch.object(channels, "client_role", return_value=role),
				patch.object(channels, "is_app_provider", return_value=False),
				patch.object(channels, "get_default_company", return_value="Demo"),
				patch("taxmate.billing.entitlement.company_may_access", return_value=True),
				patch.object(channels, "deny", side_effect=frappe.PermissionError),
			):
				for method, name in action_methods().items():
					with self.subTest(role=role, action=name):
						if name in expected:
							channels._guard_action(method, role)
						else:
							self.assertRaises(frappe.PermissionError, channels._guard_action, method, role)
