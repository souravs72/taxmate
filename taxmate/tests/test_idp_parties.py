# Copyright (c) 2026, Ascra Technologies and contributors
# For license information, please see license.txt

"""Seller/buyer split, counterparty choice, and the VAT-inclusive rule.

Run: bench --site <site> run-tests --module taxmate.tests.test_idp_parties
"""

from __future__ import annotations

import unittest

from taxmate.idp.masters import resolve_counterparty
from taxmate.idp.parties import (
	BUYER,
	SELLER,
	PrintedParty,
	counterparty,
	printed_parties,
	resolve_city_emirate,
	same_name,
	split_address,
)
from taxmate.idp.reconcile import INCLUSIVE, KEEP, can_be_inclusive, implied_rate, vat_decision, vat_matches
from taxmate.tests.test_idp_desk import NAHAR_RECEIPT

B2B_INVOICE = """
GULF LINE TRADING LLC
Office 1204, Bay Square Building 5
Business Bay, Dubai, UAE
Tel: +971 4 555 0101
Email: accounts@gulfline.ae
TRN: 100111222300003
TAX INVOICE
Bill To:
Olive Grove Kitchen LLC
Shop 3, Al Khan Street
Sharjah, UAE
TRN: 100999888700003
Invoice No: GL-2026-114
Description Qty Rate Amount
"""


class TestPrintedParties(unittest.TestCase):
	def test_till_receipt_seller_only(self):
		parties = printed_parties({}, NAHAR_RECEIPT)
		seller = parties[SELLER]
		self.assertEqual(seller.name, "NAHAR W LAIL MINIMART")
		self.assertEqual(seller.tax_id, "100376117600003")
		self.assertEqual(seller.address_line1, "SHOP NO:1 CITADEL TOWER")
		self.assertEqual(seller.address_line2, "BUSINESS BAY")
		self.assertEqual(seller.emirate, "Dubai")
		self.assertEqual(seller.city, "Dubai")
		self.assertEqual(seller.phone, "04 368 6868")
		self.assertTrue(seller.has_address())
		self.assertEqual(parties[BUYER], PrintedParty())

	def test_b2b_details_stay_with_their_party(self):
		parties = printed_parties({}, B2B_INVOICE)
		seller, buyer = parties[SELLER], parties[BUYER]
		self.assertEqual(seller.name, "GULF LINE TRADING LLC")
		self.assertEqual(seller.tax_id, "100111222300003")
		self.assertEqual(seller.email, "accounts@gulfline.ae")
		self.assertEqual(buyer.name, "Olive Grove Kitchen LLC")
		self.assertEqual(buyer.tax_id, "100999888700003")
		self.assertEqual(buyer.emirate, "Sharjah")
		self.assertEqual(buyer.address_line1, "Shop 3")
		self.assertEqual(buyer.phone, "")

	def test_header_name_wins_and_other_party_text_is_not_borrowed(self):
		header = {"supplier": "Someone Else Trading", "supplier_address": "Unit 4, Al Quoz, Dubai"}
		seller = printed_parties(header, NAHAR_RECEIPT)[SELLER]
		self.assertEqual(seller.name, "Someone Else Trading")
		self.assertEqual(seller.tax_id, "")
		self.assertEqual(seller.phone, "")
		self.assertEqual(seller.address_line1, "Unit 4")
		self.assertEqual(seller.emirate, "Dubai")

	def test_header_fills_from_matching_printed_block(self):
		seller = printed_parties({"supplier": "Nahar W Lail Minimart"}, NAHAR_RECEIPT)[SELLER]
		self.assertEqual(seller.name, "Nahar W Lail Minimart")
		self.assertEqual(seller.tax_id, "100376117600003")
		self.assertEqual(seller.emirate, "Dubai")

	def test_lone_header_trn_is_the_seller(self):
		seller = printed_parties({"supplier": "A Co", "tax_id": "100 3761 1760 0003"}, "")[SELLER]
		self.assertEqual(seller.tax_id, "100376117600003")


class TestCounterparty(unittest.TestCase):
	def setUp(self):
		self.b2b = printed_parties({}, B2B_INVOICE)
		self.till = printed_parties({}, NAHAR_RECEIPT)

	def test_purchase_takes_seller(self):
		role, party = counterparty(True, self.b2b, ["Olive Grove Kitchen LLC"], [])
		self.assertEqual((role, party.name), (SELLER, "GULF LINE TRADING LLC"))

	def test_sales_takes_buyer(self):
		role, party = counterparty(False, self.b2b, ["Gulf Line Trading"], ["100111222300003"])
		self.assertEqual((role, party.name), (BUYER, "Olive Grove Kitchen LLC"))

	def test_sales_till_receipt_without_buyer_takes_seller(self):
		role, party = counterparty(False, self.till, ["Ascra Technology LLP"], [])
		self.assertEqual((role, party.name), (SELLER, "NAHAR W LAIL MINIMART"))

	def test_own_company_is_never_the_counterparty(self):
		self.assertIsNone(counterparty(False, self.till, ["Nahar W Lail Minimart LLC"], []))
		self.assertIsNone(counterparty(True, self.till, [], ["100376117600003"]))

	def test_purchase_scanned_from_our_own_letterhead_takes_buyer(self):
		role, party = counterparty(True, self.b2b, [], ["100111222300003"])
		self.assertEqual((role, party.name), (BUYER, "Olive Grove Kitchen LLC"))


class TestParserEdges(unittest.TestCase):
	def test_trn_label_variants_are_read(self):
		for label in ("TRN No: 100376117600003", "TRN: 100376117600003", "VAT Reg No. 100376117600003"):
			body = f"ACME GENERAL TRADING LLC\n{label}\nTAX INVOICE\n"
			self.assertEqual(printed_parties({}, body)["seller"].tax_id, "100376117600003", label)

	def test_untitled_page_has_no_seller_block(self):
		body = "\n".join(f"line {n} 12345" for n in range(15))
		self.assertEqual(printed_parties({}, body)["seller"].name, "")

	def test_trading_is_part_of_the_name(self):
		self.assertFalse(same_name("ABC Trading LLC", "ABC LLC"))
		self.assertTrue(same_name("ABC Trading L.L.C", "abc trading llc"))


def _extract(doctype: str, header: dict, body: str) -> dict:
	return {"success": True, "ocr_text": body, "extracted_data": {"doctype": doctype, "header": dict(header)}}


OLIVE = (["Olive Grove Kitchen LLC"], ["100999888700003"])


class TestResolveCounterparty(unittest.TestCase):
	def test_purchase_takes_the_seller_and_its_own_trn(self):
		ex = _extract("Purchase Invoice", {}, B2B_INVOICE)
		resolve_counterparty(ex, own=OLIVE)
		self.assertEqual(ex["extracted_data"]["header"]["supplier"], "GULF LINE TRADING LLC")
		self.assertEqual(ex["counterparty"]["tax_id"], "100111222300003")

	def test_sales_takes_the_buyer_and_writes_its_trn(self):
		ex = _extract("Sales Invoice", {"tax_id": "100111222300003"}, B2B_INVOICE)
		resolve_counterparty(ex, own=(["Gulf Line Trading LLC"], ["100111222300003"]))
		header = ex["extracted_data"]["header"]
		self.assertEqual(header["customer"], "Olive Grove Kitchen LLC")
		self.assertEqual(header["tax_id"], "100999888700003")

	def test_a_party_the_read_named_is_kept(self):
		# The letterhead parser may miss the buyer; a named party the read found stays.
		ex = _extract(
			"Sales Invoice", {"customer": "Desert Rose Cafe", "tax_id": "100555666700003"}, NAHAR_RECEIPT
		)
		resolve_counterparty(ex, own=([], []))
		header = ex["extracted_data"]["header"]
		self.assertEqual(header["customer"], "Desert Rose Cafe")
		self.assertEqual(header["tax_id"], "100555666700003")
		self.assertEqual(ex["counterparty"]["name"], "Desert Rose Cafe")

	def test_our_own_company_on_the_link_is_replaced(self):
		ex = _extract("Purchase Invoice", {"supplier": "Olive Grove Kitchen L.L.C"}, B2B_INVOICE)
		resolve_counterparty(ex, own=OLIVE)
		self.assertEqual(ex["extracted_data"]["header"]["supplier"], "GULF LINE TRADING LLC")

	def test_our_trn_is_dropped_even_when_the_read_party_is_kept(self):
		ex = _extract(
			"Sales Invoice", {"customer": "Desert Rose Cafe", "tax_id": "100111222300003"}, B2B_INVOICE
		)
		resolve_counterparty(ex, own=(["Gulf Line Trading LLC"], ["100111222300003"]))
		header = ex["extracted_data"]["header"]
		self.assertEqual(header["customer"], "Desert Rose Cafe")
		self.assertNotIn("tax_id", header)

	def test_issuer_trn_is_dropped_from_a_sales_buyer_without_trn(self):
		body = B2B_INVOICE.replace("TRN: 100999888700003\n", "")
		ex = _extract("Sales Invoice", {"tax_id": "100111222300003"}, body)
		resolve_counterparty(ex, own=(["Gulf Line Trading LLC"], ["100111222300003"]))
		self.assertNotIn("tax_id", ex["extracted_data"]["header"])

	def test_only_our_company_printed_leaves_no_party(self):
		ex = _extract(
			"Sales Invoice", {"customer": "Gulf Line Trading LLC"}, "GULF LINE TRADING LLC\nTAX INVOICE\n"
		)
		resolve_counterparty(ex, own=(["Gulf Line Trading LLC"], []))
		self.assertNotIn("customer", ex["extracted_data"]["header"])


class TestTillSlipLayouts(unittest.TestCase):
	def test_greeting_and_simplified_title_are_skipped(self):
		body = "WELCOME TO\nNAHAR W LAIL MINIMART\nBUSINESS BAY, DUBAI\nTRN : 100376117600003\nSIMPLIFIED TAX INVOICE\n"
		seller = printed_parties({}, body)["seller"]
		self.assertEqual(seller.name, "NAHAR W LAIL MINIMART")
		self.assertEqual(seller.tax_id, "100376117600003")

	def test_cash_customer_is_no_buyer(self):
		body = "NAHAR W LAIL MINIMART\nTAX INVOICE\nCustomer: CASH\n"
		self.assertEqual(printed_parties({}, body)["buyer"].name, "")


class TestHelpers(unittest.TestCase):
	def test_same_name_ignores_suffix_and_case(self):
		self.assertTrue(same_name("Gulf Line Trading L.L.C", "GULF LINE TRADING LLC"))
		self.assertFalse(same_name("Gulf Line", "Olive Grove"))
		self.assertFalse(same_name("", ""))

	def test_area_is_not_an_emirate(self):
		self.assertEqual(resolve_city_emirate("Dubai", "Deira"), ("Dubai", "Dubai"))

	def test_missing_city_takes_the_emirate(self):
		self.assertEqual(resolve_city_emirate("", "DUBAI"), ("Dubai", "Dubai"))

	def test_town_names_its_emirate(self):
		self.assertEqual(resolve_city_emirate("Al Ain", ""), ("Al Ain", "Abu Dhabi"))

	def test_unknown_place_has_no_emirate(self):
		self.assertEqual(resolve_city_emirate("Deira", ""), ("Deira", ""))

	def test_split_address_keeps_a_named_town_as_city(self):
		self.assertEqual(
			split_address(["Shop 4, Main Street", "Al Ain, Abu Dhabi, UAE"]),
			("Shop 4", "Main Street", "Al Ain", "Abu Dhabi"),
		)

	def test_split_address_area_to_line_two(self):
		self.assertEqual(
			split_address(["Office 12, JLT Cluster D", "Dubai - U.A.E"]),
			("Office 12", "JLT Cluster D", "Dubai", "Dubai"),
		)


class TestVatDecision(unittest.TestCase):
	def test_gross_lines_with_tax_on_top_are_inclusive(self):
		# 6.50 paid; lines carry 6.50 gross; 5% template made it 6.83.
		self.assertEqual(
			vat_decision(line_total=6.50, draft_grand=6.83, printed_grand=6.50, printed_vat=0.31), INCLUSIVE
		)

	def test_small_printed_vat_still_counts(self):
		self.assertEqual(
			vat_decision(line_total=0.50, draft_grand=0.53, printed_grand=0.50, printed_vat=0.02), INCLUSIVE
		)

	def test_slip_without_vat_is_never_made_inclusive(self):
		# Unregistered or zero-rated supplier: backing 5% out would invent input VAT.
		self.assertEqual(
			vat_decision(line_total=100, draft_grand=105, printed_grand=100, printed_vat=0), KEEP
		)

	def test_net_lines_matching_printed_total_are_kept(self):
		self.assertEqual(vat_decision(line_total=6.19, draft_grand=6.50, printed_grand=6.50), KEEP)

	def test_untaxed_draft_is_kept(self):
		self.assertEqual(vat_decision(line_total=6.50, draft_grand=6.50, printed_grand=6.83), KEEP)

	def test_unknown_printed_total_is_kept(self):
		self.assertEqual(vat_decision(line_total=100, draft_grand=105, printed_grand=0), KEEP)

	def test_lines_that_do_not_add_up_are_left_for_review(self):
		self.assertEqual(vat_decision(line_total=90, draft_grand=94.5, printed_grand=105), KEEP)

	def test_actual_rows_cannot_be_inclusive(self):
		self.assertTrue(can_be_inclusive([{"charge_type": "On Net Total", "category": "Total"}]))
		self.assertFalse(can_be_inclusive([{"charge_type": "Actual"}]))
		self.assertFalse(can_be_inclusive([]))

	def test_valuation_and_deduct_rows_cannot_be_inclusive(self):
		self.assertFalse(can_be_inclusive([{"charge_type": "On Net Total", "category": "Valuation"}]))
		self.assertFalse(can_be_inclusive([{"charge_type": "On Net Total", "add_deduct_tax": "Deduct"}]))

	def test_vat_matches_within_rounding_only(self):
		self.assertTrue(vat_matches(draft_vat=0.31, printed_vat=0.31))
		self.assertFalse(vat_matches(draft_vat=7.38, printed_vat=5.00))
		self.assertFalse(vat_matches(draft_vat=0.0, printed_vat=0.0))


class TestImpliedRate(unittest.TestCase):
	def test_gross_slip_vat_reads_as_five_percent(self):
		# 6.50 gross with 0.31 VAT printed: 0.31 / 6.19 = 5.008%.
		self.assertEqual(implied_rate(gross_total=6.50, vat=0.31), 5.0)

	def test_snaps_to_a_standard_rate_within_rounding(self):
		self.assertEqual(implied_rate(gross_total=105.0, vat=5.0), 5.0)

	def test_non_standard_rates_are_refused(self):
		# A blended or misread ratio must not become an inclusive row.
		self.assertIsNone(implied_rate(gross_total=110.0, vat=10.0))
		self.assertIsNone(implied_rate(gross_total=155.0, vat=5.0))

	def test_small_slip_rounding_still_reads_as_five_percent(self):
		self.assertEqual(implied_rate(gross_total=0.50, vat=0.02), 5.0)
		self.assertEqual(implied_rate(gross_total=2.10, vat=0.11), 5.0)

	def test_impossible_inputs_return_none(self):
		self.assertIsNone(implied_rate(gross_total=0, vat=1))
		self.assertIsNone(implied_rate(gross_total=5, vat=5))
		self.assertIsNone(implied_rate(gross_total=10, vat=0))


if __name__ == "__main__":
	unittest.main()
