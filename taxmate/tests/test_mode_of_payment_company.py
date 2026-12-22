"""A shared Mode of Payment must not expose another company's account row.

Behaviour under test: bank_account_for_mode reads Mode of Payment Account for
the payment's company and does not permission-check the parent document.
Existing tests: taxmate.tests.test_company_isolation covers list scope, not
this lookup. None cover resolve_payment_accounts.
User: "is there no isolation based on the company? We need to build this
completely isolated for other companies. A company should not be able to see
the data of other company"
"""

from __future__ import annotations

from unittest.mock import patch

from frappe.tests.utils import FrappeTestCase

from taxmate.utils.mode_of_payment import bank_account_for_mode


class TestModeOfPaymentCompanyRow(FrappeTestCase):
	def test_lookup_reads_only_the_payment_company(self):
		seen = {}

		def get_value(doctype, *args, **kwargs):
			seen.setdefault(doctype, []).append(args[0] if args else kwargs)
			if doctype == "Mode of Payment":
				return None
			if doctype == "Mode of Payment Account":
				filters = args[0]
				self.assertEqual(filters.get("company"), "Gulf Horizon Electronics")
				return "Cash - GHE"
			if doctype == "Account":
				field = args[1] if len(args) > 1 else kwargs.get("fieldname")
				if field == "company":
					return "Gulf Horizon Electronics"
				return {"account_currency": "AED", "account_type": "Cash"}
			raise AssertionError(doctype)

		def has_permission(doctype, *args, **kwargs):
			self.assertNotEqual(doctype, "Mode of Payment")
			return True

		with (
			patch("taxmate.utils.mode_of_payment.frappe.db.exists", return_value=True),
			patch("taxmate.utils.mode_of_payment.frappe.db.get_value", side_effect=get_value),
			patch("taxmate.utils.mode_of_payment.frappe.get_meta") as meta,
			patch("taxmate.utils.mode_of_payment.frappe.has_permission", side_effect=has_permission),
		):
			meta.return_value.has_field.return_value = True
			row = bank_account_for_mode("Gulf Horizon Electronics", "Credit Card")

		self.assertEqual(row["account"], "Cash - GHE")
		self.assertIn("Mode of Payment Account", seen)
		self.assertNotIn("Ascra Technology LLP", str(seen))

	def test_preserve_accounts_unrestricted_without_scoped_flag(self):
		"""Desk / Company.on_update saves Mode of Payment without taxmate_company_scoped_save."""
		import frappe

		from taxmate.utils.mode_of_payment import preserve_other_company_accounts

		doc = frappe._dict(
			{
				"doctype": "Mode of Payment",
				"name": "Cash",
				"accounts": [
					frappe._dict({"company": "Company A", "default_account": "Cash - A"}),
					frappe._dict({"company": "Company B", "default_account": "Cash - B"}),
				],
				"flags": frappe._dict(),
			}
		)
		with (
			patch("taxmate.utils.mode_of_payment.frappe.db.exists", return_value=True),
			patch("taxmate.utils.company.frappe.session", frappe._dict(user="Administrator")),
		):
			# Must not raise TypeError: _unrestricted() missing 1 required positional argument
			preserve_other_company_accounts(doc)
		self.assertEqual(len(doc.accounts), 2)

	def test_shared_mode_of_payment_clears_custom_company(self):
		"""Adding a second company to a Mode of Payment clears custom_company."""
		import frappe

		from taxmate.uae.validation import assign_master_company

		meta = frappe._dict()
		meta.has_field = lambda f: f == "custom_company"
		doc = frappe._dict(
			{
				"doctype": "Mode of Payment",
				"name": "Cash",
				"custom_company": "Al Noor Jewellers LLC",
				"accounts": [
					frappe._dict({"company": "Al Noor Jewellers LLC", "default_account": "Cash - ANJ"}),
					frappe._dict({"company": "Kalika Jewellers", "default_account": "Cash - KJ"}),
				],
				"flags": frappe._dict(),
				"meta": meta,
			}
		)
		with (
			patch("taxmate.utils.mode_of_payment.frappe.db.exists", return_value=True),
			patch("taxmate.utils.company.frappe.session", frappe._dict(user="Administrator")),
		):
			assign_master_company(doc)
		self.assertIsNone(doc.custom_company)

	def test_has_permission_allows_system_manager_on_untagged_strict_master(self):
		"""System Manager must not be blocked from untagged Customer/Supplier rows."""
		import frappe

		from taxmate.uae.permissions import has_permission

		doc = frappe._dict({"doctype": "Customer", "name": "Legacy Customer", "custom_company": None})
		with patch("taxmate.uae.permissions.frappe.get_roles", return_value=["System Manager"]):
			self.assertTrue(has_permission(doc=doc, ptype="read", user="sysmgr@example.com"))
