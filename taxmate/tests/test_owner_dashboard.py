"""Owner dashboard — period maths, ageing buckets, budget proration, and a
smoke run of the endpoint against the test site.

Run: bench --site taxmate.site run-tests --module taxmate.tests.test_owner_dashboard
"""

from __future__ import annotations

import json
import unittest
from datetime import date
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from taxmate.api.owner_dashboard import (
	PERIODS,
	_Ctx,
	age_bucket,
	bucket_by_month,
	get_owner_dashboard,
	invoice_balance,
	month_keys,
	period_bounds,
	prorate,
)

D = date


class TestPeriodBounds(unittest.TestCase):
	def test_month_compares_same_number_of_days(self):
		b = period_bounds("month", D(2026, 9, 21))
		self.assertEqual((b["start"], b["end"]), (D(2026, 9, 1), D(2026, 9, 21)))
		self.assertEqual((b["prev_start"], b["prev_end"]), (D(2026, 8, 1), D(2026, 8, 21)))

	def test_previous_month_never_runs_into_the_current_one(self):
		b = period_bounds("month", D(2026, 3, 31))
		self.assertEqual((b["prev_start"], b["prev_end"]), (D(2026, 2, 1), D(2026, 2, 28)))

	def test_quarter(self):
		b = period_bounds("quarter", D(2026, 9, 21))
		self.assertEqual(
			(b["start"], b["prev_start"], b["prev_end"]), (D(2026, 7, 1), D(2026, 4, 1), D(2026, 6, 22))
		)

	def test_year_is_last_twelve_months(self):
		b = period_bounds("year", D(2026, 9, 21))
		self.assertEqual(
			(b["start"], b["prev_start"], b["prev_end"]), (D(2025, 10, 1), D(2024, 10, 1), D(2025, 9, 21))
		)

	def test_unknown_period_is_refused(self):
		with self.assertRaises(frappe.ValidationError):
			period_bounds("week", D(2026, 9, 21))


class TestHelpers(unittest.TestCase):
	def test_invoice_balance_is_converted_only_once(self):
		for currency, rate, expected in (
			("USD", 3.6725, 367.25),
			("AED", 3.6725, 100),
			(None, 3.6725, 100),
		):
			row = {"party_account_currency": currency, "conversion_rate": rate, "v": 100}
			self.assertAlmostEqual(invoice_balance(row, "AED"), expected)

	def test_unpriced_foreign_balances_are_unavailable(self):
		for rate in (None, 0, -1):
			row = {"party_account_currency": "USD", "conversion_rate": rate, "v": 100}
			self.assertIsNone(invoice_balance(row, "AED"))

	def test_ageing_is_company_wide_and_includes_upcoming_opening_invoices(self):
		ctx = _Ctx.__new__(_Ctx)
		ctx.company, ctx.cost_center, ctx.on = "Example", "Branch", D(2026, 9, 21)
		rows = [
			frappe._dict(due_date=D(2026, 9, 20), v=100, party_account_currency="AED"),
			frappe._dict(due_date=D(2026, 9, 21), v=100, party_account_currency="USD", conversion_rate=3.67),
			frappe._dict(due_date=D(2026, 9, 27), v=50, party_account_currency="AED"),
			frappe._dict(due_date=D(2026, 9, 28), v=75, party_account_currency="AED"),
			frappe._dict(due_date=None, v=25, party_account_currency="AED"),
		]
		with (
			patch.object(ctx, "_can", return_value=True),
			patch.object(frappe, "get_cached_value", return_value="AED"),
			patch.object(frappe, "get_list", return_value=rows) as get_list,
		):
			amounts = ctx.ageing("Purchase Invoice")

		fields = {f[0] for f in get_list.call_args.kwargs["filters"]}
		self.assertEqual(fields, {"company", "docstatus", "posting_date", "outstanding_amount"})
		self.assertEqual(amounts["overdue"], 100)
		self.assertEqual(amounts["due_soon"], 417)
		self.assertEqual(amounts["total"], 617)

	def test_month_keys(self):
		keys = month_keys(D(2026, 1, 5))
		self.assertEqual((len(keys), keys[0], keys[-1]), (12, "2025-02", "2026-01"))

	def test_age_bucket_edges(self):
		on = D(2026, 9, 21)
		cases = {
			None: "current",
			D(2026, 9, 21): "current",
			D(2026, 9, 20): "1_30",
			D(2026, 8, 22): "1_30",
			D(2026, 8, 21): "31_60",
			D(2026, 7, 22): "61_90",
			D(2026, 6, 22): "90_plus",
		}
		for due, expected in cases.items():
			self.assertEqual(age_bucket(due, on), expected, due)

	def test_prorate(self):
		self.assertAlmostEqual(
			prorate(36500, D(2026, 9, 1), D(2026, 9, 21), D(2026, 1, 1), D(2026, 12, 31)), 2100
		)
		self.assertEqual(prorate(1000, D(2027, 1, 1), D(2027, 1, 5), D(2026, 1, 1), D(2026, 12, 31)), 0.0)

	def test_bucket_by_month_ignores_rows_outside_the_window(self):
		rows = [{"d": D(2026, 9, 3), "v": 5}, {"d": "2026-09-30", "v": "2"}, {"d": D(2024, 1, 1), "v": 9}]
		self.assertEqual(bucket_by_month(rows, ["2026-08", "2026-09"], "d", "v"), [0.0, 7.0])


class TestEndpoint(FrappeTestCase):
	def test_every_period_returns_a_serialisable_payload(self):
		company = frappe.defaults.get_user_default("Company") or frappe.db.get_value("Company", {}, "name")
		if not company:
			self.skipTest("No company on this site")
		for period in PERIODS:
			data = get_owner_dashboard(period=period, company=company)
			json.dumps(data, default=str)
			self.assertEqual(len(data["months"]), 12)
			self.assertIn("flows", data)
			for key in ("invoiced", "bills", "received", "paid"):
				flow = data["flows"][key]
				if flow is not None:
					self.assertEqual(len(flow["by_month"]), 12)
