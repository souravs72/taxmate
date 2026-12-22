import unittest
from datetime import date, timedelta

from taxmate.uae_corporate_tax.utils.specialist import NATURAL, PE, PROPERTY, check_scope, interest_addback
from taxmate.uae_vat.utils.domestic_rcm import SECTORS, check_domestic_supply


class TestSpecialist(unittest.TestCase):
	def test_scope(self):
		start, end = date(2024, 1, 1), date(2024, 12, 31)
		review = {"scope_confirmed": 1, "scope_reference": "reviewed"}
		for scope in ("Resident", NATURAL, PE, PROPERTY):
			check_scope(
				scope, start, end, 1000000.01, dict(review, business_turnover=1000000.01), False, False
			)
		for scope, begin, net, proof, sbr, qfzp in [
			(NATURAL, start, 1000000, dict(review, business_turnover=1000000), False, False),
			(NATURAL, start, 2000000, review, False, False),
			(NATURAL, date(2023, 1, 1), 2000000, review, False, False),
			(NATURAL, date(2024, 2, 1), 2000000, review, False, False),
			(PE, start, 10000, {}, False, False),
			(PROPERTY, start, 10000, review, True, False),
			(NATURAL, start, 2000000, review, False, True),
			("Non-resident", start, 10000, review, False, False),
		]:
			with self.assertRaises(ValueError):
				check_scope(scope, begin, end, net, proof, sbr, qfzp)

	def test_interest(self):
		start, end = date(2024, 1, 1), date(2024, 12, 31)
		for net, ebitda, disallowed in [
			(12000000, -1, 0),
			(12000000.01, 0, 0.01),
			(18000000, 50000000, 3000000),
		]:
			self.assertEqual(interest_addback(start, end, net, ebitda), disallowed)
		for finish, net in [(date(2024, 9, 30), 5), (end, -1), (end, float("inf"))]:
			with self.assertRaises(ValueError):
				interest_addback(start, finish, net, 1000)

	def test_rcm(self):
		for sector, (start, purpose) in SECTORS.items():
			prior = start - timedelta(days=1)
			check_domestic_supply(sector, purpose, start, prior, prior, start, 1000, 50, True)
			check_domestic_supply(sector, "Resale", start, prior, prior, start, 1000, 0, False)
			for supply, intent, declaration, verification, vat in [
				(prior, purpose, prior, prior, 50),
				(start, "Own use", prior, prior, 50),
				(start, purpose, start, prior, 50),
				(start, purpose, prior, None, 50),
				(start, purpose, prior, prior, 0),
			]:
				with self.assertRaises(ValueError):
					check_domestic_supply(
						sector, intent, supply, declaration, verification, start, 1000, vat, True
					)


class TestReverseChargePayload(unittest.TestCase):
	def test_sector_codes(self):
		from taxmate.tests.test_uae_e_invoicing import golden_transaction_data
		from taxmate.uae_e_invoicing.utils.pint_ae import build_payload_from_data

		for sector, code in [
			("ELECTRONIC_DEVICES", "DL8.48.8.2"),
			("METAL_SCRAP", "DL8.48.8.3"),
			("GOLD_AND_DIAMONDS", "DL8.48.8.1"),
		]:
			data = golden_transaction_data()
			data["lines"][0].update(vat_category_code="AE", rcm_nature=sector, tax_rate=5, tax_amount=0)
			_, payload = build_payload_from_data(data)
			item = payload["InvoiceLine"][0]["Item"]
			self.assertEqual(item["CommodityClassification"][0]["NatureCode"], code)
			self.assertNotIn("RCMType", item)
