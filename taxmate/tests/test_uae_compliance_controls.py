"""Statutory boundaries and fail-closed filing checks."""

import unittest
from datetime import date
from unittest.mock import patch

import frappe

from taxmate.uae.calendar import working_date
from taxmate.uae.filing import vat_deadline
from taxmate.uae_corporate_tax.utils.corporate_tax import compute_ct, standard_tax
from taxmate.uae_corporate_tax.utils.eligibility import money, relief_period
from taxmate.uae_e_invoicing.utils.mandate import group_excluded, is_b2c_party, sla_due_date, sla_status
from taxmate.uae_vat.utils.special_regimes import beverage_rate
from taxmate.uae_vat.utils.vat_group import member_windows


class TestFilingControls(unittest.TestCase):
	def test_deadlines(self):
		with patch("taxmate.uae.filing.holidays", return_value=set()):
			self.assertEqual(vat_deadline("2026-01-31", "A"), date(2026, 3, 2))
		self.assertEqual(working_date(date(2026, 2, 28), 0, {date(2026, 3, 2)}), date(2026, 3, 3))
		self.assertEqual(sla_due_date("2027-01-04", 14, commercial=True), date(2027, 1, 22))
		self.assertEqual(
			sla_due_date("2027-01-04", 14, commercial=True, holidays={date(2027, 1, 6)}), date(2027, 1, 25)
		)
		self.assertEqual(sla_status("2027-01-04", "2027-01-22", deadline="2027-01-22"), "Met")
		self.assertEqual(sla_status("2027-01-04", "2027-01-23", deadline="2027-01-22"), "Late")

	def test_exclusions(self):
		self.assertFalse(is_b2c_party(None, "Business"))
		self.assertTrue(is_b2c_party(None, "Private consumer"))
		for day, expected in (
			("2026-12-31", False),
			("2027-01-01", True),
			("2028-12-31", True),
			("2029-01-01", False),
		):
			self.assertEqual(group_excluded(date.fromisoformat(day), "Same tax group"), expected)
			self.assertFalse(group_excluded(date.fromisoformat(day), "Business"))

	def test_excise(self):
		for sugar, rate in [(4.999, 0), (5, 0.79), (7.999, 0.79), (8, 1.09)]:
			self.assertEqual(beverage_rate(sugar, "Sugar added", True), rate)
		self.assertEqual(beverage_rate(1, "Sugar added", False), 1.09)
		self.assertEqual(beverage_rate(0, "Artificial sweeteners only", True), 0)
		self.assertEqual(beverage_rate(8, "Outside scope or exempt", True), 0)
		with self.assertRaises(ValueError):
			beverage_rate(-1, "Sugar added", True)
		with self.assertRaises(ValueError):
			beverage_rate(4, "unknown", True)

	def test_calculation(self):
		self.assertEqual(standard_tax(184317.25), 0)
		self.assertEqual(standard_tax(375000), 0)
		self.assertEqual(standard_tax(475000), 9000)
		self.assertEqual(money("1.005"), 1.01)
		self.assertTrue(relief_period(date(2023, 6, 1), date(2029, 12, 31)))
		self.assertFalse(relief_period(date(2023, 5, 31), date(2023, 12, 31)))

	def test_exclusions_for_relief(self):
		base = dict(
			company="A",
			period_start="2029-01-01",
			period_end="2029-12-31",
			elect_sbr=1,
			gl=dict(revenue=3000000, expenses=1000000, accounting_profit=2000000),
			split=dict(qualifying_revenue=0, non_qualifying_revenue=0, unclassified_revenue=0),
			settings=dict(ct_scope="Resident"),
			prior=0,
			review=dict(history_verified=1, eligibility_reference="test"),
		)
		self.assertEqual(compute_ct(**base)["tax_payable"], 0)
		for override in [
			dict(review={}),
			dict(settings=dict(ct_scope="Non-resident")),
			dict(prior=3000000.01),
			dict(settings=dict(ct_scope="Resident", large_mne=1)),
			dict(settings=dict(dmtt_scope=1)),
			dict(settings=dict(standard_rate=8)),
			dict(elect_qfzp=1),
			dict(period_end="2030-01-01"),
		]:
			with self.subTest(override=override), self.assertRaises(frappe.ValidationError):
				compute_ct(**(base | override))

	def test_group_clipping_and_permissions(self):
		members = [
			frappe._dict(company="A", from_date="2025-01-01", to_date="2026-01-15"),
			frappe._dict(company="B", from_date="2026-01-16", to_date=None),
		]
		with (
			patch.object(frappe.db, "exists", return_value=True),
			patch("frappe.get_all", return_value=members),
			patch("frappe.has_permission") as permission,
		):
			self.assertEqual(
				member_windows("G", "2026-01-01", "2026-03-31"),
				[("A", date(2026, 1, 1), date(2026, 1, 15)), ("B", date(2026, 1, 16), date(2026, 3, 31))],
			)
			permission.side_effect = [True, frappe.PermissionError]
			with self.assertRaises(frappe.PermissionError):
				member_windows("G", "2026-01-01", "2026-03-31")

	def test_registration_thresholds(self):
		from taxmate.uae_vat.utils.registration import screen

		for values, expected in [
			(dict(past_standard=187500), "Below"),
			(dict(past_standard=375000), "Voluntary"),
			(dict(past_zero=375000, past_imports=0.01), "Mandatory"),
			(dict(forecast_expenses=187501), "Voluntary"),
			(dict(forecast_standard=375001), "Mandatory"),
			(dict(past_standard=175000, forecast_standard=175000), "Below"),
			(dict(registered=1, past_standard=0), "Review deregistration"),
			(dict(registered=1, past_standard=350000), "Monitor"),
			(dict(residency="Non-resident", past_standard=1), "Mandatory"),
			(dict(residency="Non-resident", past_standard=1, other_liable=1), "Review non-resident"),
		]:
			self.assertTrue(screen(values)["result"].startswith(expected))
		with self.assertRaises(ValueError):
			screen(dict(past_imports=-1))

	def test_top_up(self):
		from taxmate.uae_corporate_tax.utils.eligibility import requires_top_up_review

		self.assertTrue(requires_top_up_review(date(2025, 1, 1), True, 2))
		self.assertFalse(requires_top_up_review(date(2025, 1, 1), True, 1))
		self.assertFalse(requires_top_up_review(date(2024, 12, 31), True, 2))
		self.assertFalse(requires_top_up_review(date(2025, 1, 1), False, 4))
		with self.assertRaises(ValueError):
			requires_top_up_review(date(2025, 1, 1), True, 5)

	def test_transmission_guards(self):
		from taxmate.uae_e_invoicing.overrides.sales_invoice import before_cancel
		from taxmate.uae_e_invoicing.utils import e_invoice

		log = frappe._dict(status="Failed", uuid="fixture")
		self.assertFalse(e_invoice.retry_authorized(log))
		log.absence_reference = "Provider ticket"
		self.assertTrue(e_invoice.retry_authorized(log))
		log.asp_document_id = "id"
		self.assertFalse(e_invoice.retry_authorized(log))
		log.status = "Accepted"
		self.assertFalse(e_invoice.retry_authorized(log))
		with self.assertRaises(frappe.ValidationError):
			before_cancel(frappe._dict(uae_e_invoice_status="Accepted", name="fixture"))

	def test_queue_runs_only_once(self):
		from unittest.mock import MagicMock

		from taxmate.uae_e_invoicing.utils import e_invoice

		doc = MagicMock(docstatus=1)
		doc.get.side_effect = ["Queued", "Submitted"]
		with (
			patch("frappe.get_doc", return_value=doc),
			patch("taxmate.setup.channels.check_job"),
			patch.object(e_invoice, "is_e_invoice_applicable", return_value=True),
			patch.object(e_invoice, "generate_and_submit") as send,
		):
			e_invoice.process_queued("example", "Sales Invoice")
			e_invoice.process_queued("example", "Sales Invoice")
			send.assert_called_once_with(doc)

	def test_annual_standard_method(self):
		from taxmate.uae_vat.utils.apportionment import annual_adjustment

		self.assertEqual(annual_adjustment(1, 2, 1000, 400, 360), -70)
		self.assertEqual(annual_adjustment(1, 1, 1000000, 450000, 750000), 50000)
		self.assertEqual(annual_adjustment(1, 1, 1000000, 450000, 750001), 300001)
		self.assertEqual(annual_adjustment(1, 1, 1000000, 450000, 240000), -210000)
		for values in [(0, 0, 100, 0, 0), (10, 10, 10, 11, 0), (-1, 2, 3, 1, 2)]:
			with self.assertRaises(ValueError):
				annual_adjustment(*values)

	def test_group_refunds_and_dates(self):
		from taxmate.uae_vat.utils.vat_201 import append_vat_201_totals
		from taxmate.uae_vat.utils.vat_group import internal_vouchers

		_, totals = append_vat_201_totals(
			[dict(box_no="1a", vat_amount=100), dict(box_no="2", vat_amount=-10)]
		)
		self.assertEqual(totals["net_vat_due"], 90)
		rows = [
			frappe._dict(name=str(i), posting_date=date(2026, 1, i), represents_company="B")
			for i in (1, 2, 3)
		]
		with patch("frappe.get_all", return_value=rows):
			links = internal_vouchers("A", "2026-01-01", "2026-01-03", [("B", "2026-01-02", "2026-01-02")])
			self.assertEqual(links, {"Sales Invoice": ("2",), "Purchase Invoice": ("2",)})

	def test_filing_action_requires_active_company_and_subscription(self):
		from taxmate.uae.filing import check_action_company

		with (
			patch("taxmate.utils.company.get_default_company", return_value="A"),
			patch("taxmate.setup.spa_roles.spa_role_of", return_value="accountant"),
			patch("taxmate.api.resource.assert_company_read") as company_read,
			patch("frappe.has_permission") as permission,
			patch("taxmate.billing.entitlement.require_company_entitlement") as entitlement,
		):
			for other in ("B", ""):
				with self.assertRaises(frappe.PermissionError):
					check_action_company(frappe._dict(company=other))
			entitlement.assert_not_called()
			entitlement.side_effect = frappe.PermissionError
			with self.assertRaises(frappe.PermissionError):
				check_action_company(frappe._dict(company="A"))
			company_read.assert_called_once_with("A")
			permission.assert_called_once_with("Company", "read", "A", throw=True)
			entitlement.assert_called_once_with("A")
