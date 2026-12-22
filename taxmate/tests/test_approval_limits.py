import unittest

from taxmate.setup.approval import delegated, limit_value


class TestDelegation(unittest.TestCase):
	def test_valid_limits(self):
		for value in ("100", "100.50", "0"):
			self.assertEqual(limit_value(value), value)
		for value in ("", None, "-1", "0.005", "1e99", "NaN", "Infinity"):
			with self.assertRaises(ValueError):
				limit_value(value)

	def test_thresholds(self):
		caps = {"sales": "100", "purchases": "80", "stock": "40"}
		for dt, value, expected in (
			("Sales Order", 100, True),
			("Quotation", -100, True),
			("Sales Order", "100.01", False),
			("Purchase Order", 81, False),
			("Purchase Receipt", 80, True),
			("Pick List", None, False),
			("Delivery Note", 0, False),
		):
			self.assertEqual(delegated(dt, {"base_grand_total": value}, caps), expected)
		self.assertFalse(delegated("Sales Order", {"base_grand_total": 5}, {}))
		self.assertFalse(delegated("Sales Order", {"base_grand_total": 5}, {"sales": 0}))
		for outgoing, expected in ((40, True), (41, False), (None, False)):
			self.assertEqual(
				delegated(
					"Stock Entry", {"total_incoming_value": 10, "total_outgoing_value": outgoing}, caps
				),
				expected,
			)
