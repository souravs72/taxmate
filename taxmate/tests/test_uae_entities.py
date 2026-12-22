from datetime import date
from unittest import TestCase

from taxmate.uae_corporate_tax.utils import entity_rules as rules

START = date(2025, 1, 1)


class EntityRulesTest(TestCase):
	def test_bad_amounts(self):
		for invalid in ("bad", "NaN", "Infinity", None):
			with self.assertRaises(ValueError):
				rules.number(invalid)
		for invalid in (-1, 101):
			with self.assertRaises(ValueError):
				rules.percentage(invalid)

	def test_four_separate_rights(self):
		rights = dict(capital_pct=95, vote_pct=95, profit_pct=95, asset_pct=95)
		rules.ownership(rights)
		for right in rights:
			with self.subTest(right=right), self.assertRaises(ValueError):
				rules.ownership({**rights, right: 94.999})

	def test_reconciliation(self):
		books = [dict(revenue=600000.11, expenses=200000), dict(revenue=500000.22, expenses=100000)]
		review = dict(
			group_count=2,
			eliminate_revenue=40000,
			eliminate_expenses=35000,
			audited_revenue=1060000.33,
			audited_expenses=265000,
		)
		self.assertEqual(
			rules.aggregate(books, review),
			dict(revenue=1060000.33, expenses=265000, accounting_profit=795000.33),
		)
		for change in (dict(group_count=3), dict(audited_revenue=1060000.34), dict(eliminate_expenses=35001)):
			with self.assertRaises(ValueError):
				rules.aggregate(books, {**review, **change})
		with self.assertRaises(ValueError):
			rules.aggregate(books[:1], dict(group_count=1))

	def check(self, category, *, start=START, listing=None, **inputs):
		evidence = dict(
			category=category,
			ongoing=1,
			legal_reference="FTA decision",
			investor_data=1,
			fund_conditions=1,
			independent_management=1,
			partnership_conditions=1,
			fund_revenue=100,
			ancillary_revenue=5,
			property_value=100000000.01,
			rental_pct=70,
			float_pct=20,
			float_verified=1,
		)
		rules.exemption_checks({**evidence, **inputs}, start, listing)

	def test_exempt_categories(self):
		for category, field in (
			(rules.PUBLIC, "listed_benefit"),
			(rules.PENSION, "pension_conditions"),
			(rules.OWNED, "wholly_owned"),
		):
			with self.assertRaises(ValueError):
				self.check(category)
			self.check(category, **{field: 1})
		with self.assertRaises(ValueError):
			self.check("Other")

	def test_fund_evidence(self):
		for category in rules.FUND_TYPES:
			for change in (
				dict(start=date(2024, 12, 31)),
				dict(legal_reference=" "),
				dict(ongoing=0),
				dict(investor_data=0),
				dict(fund_conditions=0),
			):
				with self.assertRaises(ValueError):
					self.check(category, institutional=1, **change)

	def test_investment_business(self):
		for category in (rules.QIF, rules.QLP):
			self.check(category)
			for change in (dict(fund_revenue=0), dict(ancillary_revenue=-1), dict(ancillary_revenue=5.01)):
				with self.assertRaises(ValueError):
					self.check(category, **change)
		with self.assertRaises(ValueError):
			self.check(rules.QIF, independent_management=0)
		with self.assertRaises(ValueError):
			self.check(rules.QLP, partnership_conditions=0)

	def test_reit(self):
		self.check(rules.REIT, institutional=1)
		self.check(rules.REIT, listing=START)
		for day in (1, 31):
			self.check(rules.REIT, listing=date(2025, 5, day), float_pct=10)
		for change in (
			dict(listing=None),
			dict(property_value=100000000),
			dict(rental_pct=69.99),
			dict(float_verified=0),
			dict(listing=date(2025, 5, 1), float_pct=9.99),
			dict(listing=date(2025, 6, 1), float_pct=19.99),
			dict(listing=date(2025, 4, 30), float_pct=10),
		):
			with self.assertRaises(ValueError):
				self.check(rules.REIT, **{"listing": START, **change})

	def test_investor_adjustment(self):
		def amount(**updates):
			data = dict(
				fund_kind=rules.QIF,
				fund_checked=1,
				fund_statement="annual schedule",
				fund_distribution=1500,
				fund_rights=30,
				fund_investors=9,
				fund_property_pct=20,
				fund_property_income=0,
				fund_net=5000,
			)
			return rules.investor_adjustment({**data, **updates}, START)

		self.assertEqual(amount(), 3500)
		self.assertEqual(amount(fund_kind=rules.QLP), 3500)
		self.assertEqual(amount(fund_investors=10, fund_rights=50), 3500)
		self.assertEqual(amount(fund_investors=10, fund_rights=49.99, fund_influence=1), 3500)
		self.assertEqual(amount(fund_investors=10, fund_net=0, fund_property_income=1000), -700)
		self.assertEqual(amount(fund_kind=rules.REIT, fund_net=0, fund_property_income=1000), -700)
		self.assertEqual(amount(fund_rights=29.99, fund_property_pct=10, fund_net=0), -1500)
		for updates in (
			dict(fund_checked=0),
			dict(fund_distribution=-1),
			dict(fund_investors=0),
			dict(fund_investors=1.5),
			dict(fund_property_income=1),
			dict(fund_kind=rules.REIT),
		):
			with self.assertRaises(ValueError):
				amount(**updates)


class GroupPermissionTest(TestCase):
	def test_other_company_read_is_confined_to_one_authorized_member(self):
		from unittest.mock import patch

		import frappe

		from taxmate.uae import permissions

		member = frappe._dict(doctype="UAE CT Settings", company="Member")
		other = frappe._dict(doctype="UAE CT Settings", company="Member")

		def allowed(doc, action="read"):
			return permissions.has_permission(doc, action, "accountant")

		def check(action):
			self.assertTrue(allowed(member, action))
			self.assertFalse(allowed(member, "write"))
			self.assertFalse(allowed(other))
			raise RuntimeError("stop")

		member.check_permission = check
		with (
			patch.object(frappe, "get_roles", return_value=["Accounts Manager"]),
			patch.object(permissions, "_user_companies", return_value=["Parent", "Member"]) as companies,
			patch.object(permissions, "_companies_for_query", return_value=["Parent"]),
		):
			self.assertFalse(allowed(member))
			with self.assertRaises(RuntimeError):
				permissions.check_member_settings_read(member)
			self.assertFalse(allowed(member))
			companies.return_value = ["Parent"]
			member.check_permission = lambda action: self.assertFalse(allowed(member, action))
			permissions.check_member_settings_read(member)
