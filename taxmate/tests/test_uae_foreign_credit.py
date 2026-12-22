import unittest

from taxmate.uae_corporate_tax.utils.foreign_credit import foreign_credits


class TestForeignCredit(unittest.TestCase):
	def test_fta_examples(self):
		row = dict(income_source="X Interest", evidence="X1", net_income=1000000, paid=50000, claimed=50000)
		self.assertEqual(foreign_credits([row], 10000000, 866250, 50000), (50000, [50000]))
		x = dict(row, net_income=100000, paid=1000, claimed=1000)
		y = dict(row, income_source="Y", net_income=500000, claimed=16875)
		self.assertEqual(foreign_credits([x, y], 600000, 20250, 17875), (51000, [1000, 16875]))
		with self.assertRaises(ValueError):
			foreign_credits([x, dict(y, claimed=16876)], 600000, 20250, 17876)

	def test_invalid_credit(self):
		row = dict(income_source="X", evidence="proof", net_income=100, paid=20, claimed=5)
		for values in [
			dict(evidence=" "),
			dict(paid=-1),
			dict(net_income=0),
			dict(paid="NaN"),
			dict(claimed="invalid"),
			dict(claimed=0.001),
		]:
			with self.assertRaises(ValueError):
				foreign_credits([dict(row, **values)], 500, 25, 5)
		for rows, claim in [([], 5), ([row], 6), ([row, dict(row, income_source=" x ")], 10)]:
			with self.assertRaises(ValueError):
				foreign_credits(rows, 500, 25, claim)
		self.assertEqual(foreign_credits([dict(row, claimed=0)], -1, 0, 0), (20, [0]))
