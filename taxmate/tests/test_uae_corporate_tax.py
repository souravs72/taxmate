"""Phase 4 UAE Corporate Tax arithmetic (no site fixtures required)."""

from __future__ import annotations

import inspect
import unittest
from datetime import date

import frappe

from taxmate.uae_corporate_tax.utils.corporate_tax import (
	compute_ct,
	de_minimis_ok,
	fetch_gl_totals,
	filing_deadline_status,
	filing_due_date,
	qfzp_tax,
	sbr_available,
	standard_tax,
	taxable_profit,
)
from taxmate.uae_corporate_tax.utils.eligibility import (
	income_after_losses,
	net_due,
	relief_period,
	valid_ct_number,
)

REVIEW = {
	"history_verified": 1,
	"eligibility_reference": "reviewed",
	"qfzp_review": 1,
	"qfzp_total": 1000000,
	"qfzp_nonqualifying": 40000,
	"qfzp_taxable": 12000,
}
SPLIT = {"qualifying_revenue": 0, "non_qualifying_revenue": 0, "unclassified_revenue": 0}


class TestBridge(unittest.TestCase):
	def test_add_backs_and_deductions(self):
		self.assertEqual(
			taxable_profit(
				1000,
				[
					{"adjustment_type": "Add-back", "amount": 200},
					{"adjustment_type": "Deduction", "amount": 50},
				],
			),
			1150.0,
		)


class TestStandardRate(unittest.TestCase):
	def test_zero_inside_band(self):
		self.assertEqual(standard_tax(375_000), 0.0)

	def test_nine_percent_above_band(self):
		self.assertEqual(standard_tax(475_000), 9000.0)


class TestSmallBusinessRelief(unittest.TestCase):
	def test_eligible_under_three_million(self):
		self.assertTrue(sbr_available(2_999_999, 0, "2026-12-31"))

	def test_ineligible_if_prior_exceeded(self):
		self.assertFalse(sbr_available(1_000_000, 3_000_001, "2026-12-31"))

	def test_period_boundaries(self):
		self.assertTrue(sbr_available(3_000_000, 0, "2029-12-31"))
		self.assertFalse(sbr_available(3_000_000, 0, "2030-01-01"))
		self.assertFalse(sbr_available(3_000_000, None, "2027-12-31"))
		self.assertFalse(relief_period(date(2023, 5, 31), date(2023, 12, 31)))

	def test_exclusions_and_evidence(self):
		for settings, review in [
			({"ct_scope": "Resident"}, {}),
			({"ct_scope": "Non-resident"}, REVIEW),
			({"ct_scope": "Resident", "large_mne": 1}, REVIEW),
		]:
			with self.assertRaises(frappe.ValidationError):
				compute_ct(
					"Test",
					"2027-01-01",
					"2027-12-31",
					elect_sbr=1,
					settings=settings,
					gl={"revenue": 500000, "expenses": 0, "accounting_profit": 500000},
					split=SPLIT,
					prior=0,
					review=review,
				)

	def test_compute_zeros_taxable(self):
		result = compute_ct(
			"Test Co",
			"2026-01-01",
			"2026-12-31",
			elect_sbr=1,
			elect_qfzp=0,
			settings={"ct_scope": "Resident"},
			review=REVIEW,
			gl={"revenue": 1_000_000, "expenses": 400_000, "accounting_profit": 600_000},
			split={"qualifying_revenue": 0, "non_qualifying_revenue": 0, "unclassified_revenue": 0},
			prior=0,
		)
		self.assertEqual(result["regime"], "Small Business Relief")
		self.assertEqual(result["taxable_profit"], 0.0)
		self.assertEqual(result["tax_payable"], 0.0)


class TestQfzp(unittest.TestCase):
	def test_de_minimis_lower_of_five_percent_or_five_million(self):
		self.assertTrue(de_minimis_ok(40_000, 1_000_000))
		self.assertFalse(de_minimis_ok(60_000, 1_000_000))

	def test_attribution_required(self):
		with self.assertRaises(ValueError):
			qfzp_tax(200000, 960000, 40000, 1000000)
		self.assertEqual(qfzp_tax(200000, 960000, 40000, 1000000, attributed_income=0), (0, True))
		self.assertEqual(qfzp_tax(500000, 900000, 100000, 1000000), (11250, False))
		with self.assertRaises(ValueError):
			qfzp_tax(1000, 0, 200, 100)
		self.assertFalse(de_minimis_ok(5.01, 100.11))

	def test_gl_income_not_on_invoices_counts_as_non_qualifying(self):
		result = compute_ct(
			"FZ Co",
			"2026-01-01",
			"2026-12-31",
			elect_sbr=0,
			elect_qfzp=1,
			settings={"ct_scope": "Resident"},
			review=REVIEW,
			gl={"revenue": 1_000_000, "expenses": 800_000, "accounting_profit": 200_000},
			split={
				"qualifying_revenue": 960_000,
				"non_qualifying_revenue": 0,
				"unclassified_revenue": 0,
			},
			prior=0,
		)
		self.assertEqual(result["unclassified_revenue"], 40_000.0)
		self.assertEqual(result["non_qualifying_revenue"], 40_000.0)
		self.assertEqual(result["tax_payable"], 1080.0)

	def test_no_375k_band_for_qfzp(self):
		result = compute_ct(
			"FZ Co",
			"2026-01-01",
			"2026-12-31",
			elect_sbr=0,
			elect_qfzp=1,
			settings={"ct_scope": "Resident"},
			review=REVIEW,
			gl={"revenue": 1_000_000, "expenses": 800_000, "accounting_profit": 200_000},
			split={
				"qualifying_revenue": 960_000,
				"non_qualifying_revenue": 40_000,
				"unclassified_revenue": 0,
			},
			prior=0,
		)
		self.assertEqual(result["regime"], "QFZP")
		self.assertEqual(result["tax_payable"], 1080.0)


class TestDueDate(unittest.TestCase):
	def test_nine_months_after_period_end(self):
		self.assertEqual(str(filing_due_date("2025-12-31")), "2026-09-30")
		self.assertEqual(str(filing_due_date("2026-06-30", "Company")), "2027-03-31")
		self.assertEqual(str(filing_due_date("2026-06-13")), "2027-03-13")

	def test_ct_registration(self):
		self.assertFalse(valid_ct_number("100000000000003", None))
		self.assertFalse(valid_ct_number("100000000000004", "100000000000004"))
		self.assertFalse(valid_ct_number("wrong", None))
		self.assertTrue(valid_ct_number("100000000000004", None))

	def test_loss_and_credit(self):
		self.assertEqual(income_after_losses(100, 75), 25)
		self.assertEqual(net_due(20, 5), 15)
		for fn, args in [(net_due, (20, 21)), (income_after_losses, (100, 76))]:
			with self.assertRaises(ValueError):
				fn(*args)

	def test_deadline_status(self):
		self.assertEqual(filing_deadline_status("2026-09-30", 1, today="2026-10-01"), "Filed")
		self.assertEqual(filing_deadline_status("2026-09-30", 0, today="2026-10-01"), "Overdue")
		self.assertEqual(filing_deadline_status("2026-09-30", 0, today="2026-09-15", lead_days=30), "Due")
		self.assertEqual(
			filing_deadline_status("2026-09-30", 0, today="2026-01-01", lead_days=30), "Upcoming"
		)


class TestAdjustmentsInCompute(unittest.TestCase):
	def test_add_backs_flow_into_taxable(self):
		result = compute_ct(
			"Test Co",
			"2026-01-01",
			"2026-12-31",
			adjustments=[
				{"adjustment_type": "Add-back", "amount": 50_000},
				{"adjustment_type": "Deduction", "amount": 10_000},
			],
			elect_sbr=0,
			elect_qfzp=0,
			settings={"ct_scope": "Resident"},
			review=REVIEW,
			gl={"revenue": 500_000, "expenses": 100_000, "accounting_profit": 400_000},
			split={"qualifying_revenue": 0, "non_qualifying_revenue": 0, "unclassified_revenue": 0},
			prior=0,
		)
		self.assertEqual(result["taxable_profit"], 440_000.0)
		self.assertEqual(result["tax_payable"], 5_850.0)


class TestGLBridge(unittest.TestCase):
	def test_period_close_and_opening_are_excluded(self):
		src = inspect.getsource(fetch_gl_totals)
		self.assertIn("Period Closing Voucher", src)
		self.assertIn("is_opening", src)


class TestQfzpShareCap(unittest.TestCase):
	def test_nq_share_cannot_exceed_taxable(self):
		with self.assertRaises(ValueError):
			qfzp_tax(100_000, 0, 2_000_000, 1_000_000, percent=300, cap=10_000_000)


class TestMutualExclusion(unittest.TestCase):
	def test_sbr_and_qfzp_cannot_combine(self):
		with self.assertRaises(Exception):
			compute_ct(
				"X",
				"2026-01-01",
				"2026-12-31",
				elect_sbr=1,
				elect_qfzp=1,
				settings={"ct_scope": "Resident"},
				review=REVIEW,
				gl={"revenue": 1, "expenses": 0, "accounting_profit": 1},
				split={"qualifying_revenue": 0, "non_qualifying_revenue": 0, "unclassified_revenue": 0},
				prior=0,
			)
