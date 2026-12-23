# Copyright (c) 2026, Ascra Technologies and contributors
# For license information, please see license.txt

"""A Scan never shows a figure it made up as if it were read from the page."""

from __future__ import annotations

import unittest
from unittest.mock import patch

from taxmate.tests.test_idp_desk import NAHAR_RECEIPT


def _extract(doctype: str, header: dict, items: list, ocr_text: str = "") -> dict:
	return {
		"success": True,
		"ocr_text": ocr_text,
		"extracted_data": {"doctype": doctype, "header": header, "items": items},
		"validation": {"is_valid": True, "errors": [], "warnings": [], "missing_masters": []},
	}


class TestProvenanceHelpers(unittest.TestCase):
	def test_line_from_total_keeps_qty_times_rate_equal_to_amount(self):
		from taxmate.idp.provenance import line_from_total

		row = line_from_total("Consulting", 1000, qty=3)
		self.assertEqual(row["qty"], 3)
		self.assertEqual(row["amount"], 1000)
		self.assertAlmostEqual(row["qty"] * row["rate"], row["amount"], delta=0.02)

	def test_line_from_total_defaults_to_one_unit(self):
		from taxmate.idp.provenance import line_from_total

		row = line_from_total("Services as per document", "271,000.00")
		self.assertEqual(row["qty"], 1)
		self.assertEqual(row["rate"], 271000.0)
		self.assertEqual(row["amount"], 271000.0)

	def test_mark_derived_records_each_reason_once(self):
		from taxmate.idp.provenance import derived_reasons, mark_derived

		data: dict = {}
		mark_derived(data, "items", "items_from_total")
		mark_derived(data, "items", "items_from_total")
		mark_derived(data, "items", "vat_split")
		self.assertEqual(derived_reasons(data), ["items_from_total", "vat_split"])

	def test_truncated_pages_are_recorded(self):
		from taxmate.idp.provenance import derived_reasons, mark_truncated_pages

		extracted = _extract("Purchase Invoice", {}, [])
		extracted["pages_read"] = 3
		extracted["page_count"] = 7
		mark_truncated_pages(extracted)
		self.assertEqual(derived_reasons(extracted["extracted_data"]), ["pages_truncated"])

	def test_all_pages_read_records_nothing(self):
		from taxmate.idp.provenance import derived_reasons, mark_truncated_pages

		extracted = _extract("Purchase Invoice", {}, [])
		extracted["pages_read"] = 2
		extracted["page_count"] = 2
		mark_truncated_pages(extracted)
		self.assertEqual(derived_reasons(extracted["extracted_data"]), [])


class TestNoSilentFabrication(unittest.TestCase):
	def test_line_seeded_from_total_is_marked_derived(self):
		from taxmate.idp.masters import normalize_extract
		from taxmate.idp.provenance import derived_reasons

		extracted = _extract("Sales Invoice", {"customer": "X", "net_total": 500}, [])
		normalize_extract(extracted)
		data = extracted["extracted_data"]
		self.assertEqual(len(data["items"]), 1)
		self.assertIn("items_from_total", derived_reasons(data))

	def test_read_lines_are_not_marked_derived(self):
		from taxmate.idp.masters import normalize_extract
		from taxmate.idp.provenance import derived_reasons

		rows = [{"item_name": "Widget", "qty": 2, "rate": 5, "amount": 10}]
		extracted = _extract("Sales Invoice", {"customer": "X", "net_total": 10}, rows)
		normalize_extract(extracted)
		self.assertEqual(derived_reasons(extracted["extracted_data"]), [])

	def test_salvage_with_printed_quantity_keeps_line_math(self):
		from taxmate.idp.masters import salvage_from_ocr_text
		from taxmate.idp.provenance import derived_reasons

		text = (
			"ACME TRADING LLC\nTAX INVOICE\nBill To: Some Buyer\n"
			"Description\nAnnual software subscription license\nQuantity\n4\n"
			"SUBTOTAL 2000.00\n"
		)
		extracted = _extract(
			"Purchase Invoice",
			{"supplier": "ACME TRADING LLC", "net_total": 2000},
			[{"item_name": "ACME TRADING LLC"}],
			ocr_text=text,
		)
		salvage_from_ocr_text(extracted, text)
		data = extracted["extracted_data"]
		row = data["items"][0]
		self.assertEqual(row["qty"], 4)
		self.assertEqual(row["amount"], 2000)
		self.assertAlmostEqual(row["qty"] * row["rate"], row["amount"], delta=0.02)
		self.assertIn("items_from_total", derived_reasons(data))

	def test_vat_split_rows_are_marked_derived(self):
		from taxmate.idp.masters import salvage_from_ocr_text
		from taxmate.idp.provenance import derived_reasons

		extracted = _extract(
			"Purchase Invoice",
			{},
			[{"item_name": "Galaxy Strawberry", "qty": 4, "rate": 1, "amount": 4}],
			ocr_text=NAHAR_RECEIPT,
		)
		salvage_from_ocr_text(extracted, NAHAR_RECEIPT)
		self.assertIn("vat_split", derived_reasons(extracted["extracted_data"]))


class TestReviewShowsDerived(unittest.TestCase):
	@patch("taxmate.idp.masters.link_readable", new=lambda *_: True)
	def test_derived_lines_block_submit_and_are_named(self):
		from taxmate.idp.desk import review_from_extract
		from taxmate.idp.provenance import mark_derived

		extracted = _extract(
			"Sales Invoice",
			{"customer": "X", "net_total": 500},
			[{"item_name": "Services as per document", "qty": 1, "rate": 500, "amount": 500}],
		)
		mark_derived(extracted["extracted_data"], "items", "items_from_total")
		review = review_from_extract(extracted, route="/invoices")
		self.assertEqual(review["derived"], ["items_from_total"])
		self.assertFalse(review["can_submit"])
		self.assertTrue(all(item.get("derived") for item in review["items"]))

	@patch("taxmate.idp.masters.link_readable", new=lambda *_: True)
	def test_read_document_has_no_derived_notice(self):
		from taxmate.idp.desk import review_from_extract

		extracted = _extract(
			"Sales Invoice",
			{"customer": "X", "net_total": 10},
			[{"item_name": "Widget", "qty": 2, "rate": 5, "amount": 10}],
		)
		review = review_from_extract(extracted, route="/invoices")
		self.assertEqual(review["derived"], [])
		self.assertFalse(any(item.get("derived") for item in review["items"]))


if __name__ == "__main__":
	unittest.main()
