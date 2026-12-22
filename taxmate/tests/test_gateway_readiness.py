import unittest
from types import SimpleNamespace
from unittest.mock import patch

from taxmate.billing import setup_gateway as gateway


class TestReadiness(unittest.TestCase):
	def test_gateway_must_match_ledger(self):
		row = dict(company="A", payment_gateway=gateway.GATEWAY, payment_account="A bank", currency="AED")

		def missing(**overrides):
			return gateway._missing(
				True, "A", True, True, True, SimpleNamespace(**(row | overrides)), "A bank"
			)

		self.assertEqual(missing(), [])
		for key in row:
			self.assertTrue(missing(**{key: "other"}))
		self.assertEqual(len(gateway._missing(False, None, False, False, False, None, None)), 6)

	@patch.object(gateway, "frappe")
	def test_check_candidate_without_switching(self, site):
		self.assertIsNone(gateway._validated_bank(None))
		site.db.get_value.return_value = ("Bank", "AED")
		site.db.exists.return_value = False
		self.assertIsNone(gateway._validated_bank("A"))
		site.db.exists.return_value = True
		self.assertEqual(gateway._validated_bank("A"), "Bank")
		site.db.exists.assert_called_with(
			"Account",
			{
				"name": "Bank",
				"company": "A",
				"account_type": "Bank",
				"account_currency": "AED",
				"disabled": 0,
				"is_group": 0,
			},
		)
		site.db.set_single_value.assert_not_called()
