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
