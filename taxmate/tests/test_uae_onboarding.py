from unittest import TestCase
from unittest.mock import patch

import frappe

from taxmate.api.uae_setup import _state
from taxmate.uae import register_access as access
from taxmate.uae.onboarding import invalid_fields, missing_fields, registration_valid


class TestOnboarding(TestCase):
	def test_registration_numbers(self):
		vat = "100000000000001"
		self.assertTrue(registration_valid("100000000000002", vat))
		for number in (vat, "", vat[:-1], vat + "1", "\u0661" * 15):
			self.assertFalse(registration_valid(number, vat))
		self.assertCountEqual(
			invalid_fields(dict(tax_id="123", ct_trn="123", ownership="unknown")),
			["tax_id", "ct_trn", "ownership"],
		)

	def test_dates(self):
		for bad in ("2025-02-29", "20241231", "2026-1-01"):
			self.assertIn("vat_start", invalid_fields(dict(vat_start=bad)))
		period = dict(ct_period_start="2024-02-29", ct_period_end="2024-12-31")
		self.assertEqual(invalid_fields(period), [])
		self.assertCountEqual(
			invalid_fields(dict(**period, ct_effective_from="2024-03-01", ct_effective_until="2024-12-01")),
			["ct_period_start", "ct_effective_until"],
		)
		self.assertIn(
			"ct_period_end", invalid_fields(dict(ct_period_start="2026-02-01", ct_period_end="2026-01-31"))
		)
		self.assertIn(
			"taxmate_vat_first_period_start",
			invalid_fields(
				dict(taxmate_vat_first_period_start="2025-01-02", taxmate_vat_filing_frequency="Quarterly")
			),
		)

	def test_conditional_requirements(self):
		minimal = dict.fromkeys(missing_fields({}), "provided")
		self.assertFalse(missing_fields(minimal))
		minimal.update(
			vat_status="Registered",
			ct_status="Registered",
			invoicing="Provider appointed",
			taxmate_vat_filing_frequency="Quarterly",
		)
		self.assertCountEqual(
			missing_fields(minimal),
			[
				"ct_trn",
				"ct_certificate",
				"ct_effective_from",
				"ct_period_start",
				"ct_period_end",
				"tax_id",
				"vat_start",
				"group_status",
				"taxmate_vat_first_period_start",
				"provider",
				"legal_registration_identifier_type",
				"legal_registration_identifier",
				"uae_peppol_id",
			],
		)
		minimal.update(taxmate_vat_filing_frequency="Monthly")
		self.assertNotIn("taxmate_vat_first_period_start", missing_fields(minimal))

	def test_draft_preserves_newer_company_values(self):
		company = frappe._dict(name="Example", email="new@example.org", modified="1")
		draft = frappe._dict(
			modified="3", draft='{"email":["old@example.org","draft@example.org"],"legal_form":["","LLC"]}'
		)
		state = _state(company, None, draft)
		self.assertEqual(state["revision"], "1||3")
		self.assertEqual(state["conflicts"], ["email"])
		self.assertEqual(state["values"]["email"], company.email)
		self.assertEqual(state["values"]["legal_form"], "LLC")

	def test_register_scope(self):
		with (
			patch.object(access, "is_app_provider", return_value=False),
			patch.object(access, "spa_roles_of") as roles,
		):
			for role in ("clerk", "viewer", "manager", "accountant", "owner"):
				roles.return_value = [role]
				elevated = role in ("accountant", "owner")
				for dt in access.OPERATIONS | access.RESTRICTED | access.PRIVATE:
					self.assertEqual(
						access.allowed(dt, "read", "example"),
						dt in access.OPERATIONS or (elevated and dt in access.RESTRICTED),
					)
					for action in ("write", "create", "delete", "submit", "cancel", "amend"):
						self.assertEqual(
							access.allowed(dt, action, "example"), elevated and dt not in access.PRIVATE
						)


class TestWorksheet(TestCase):
	def test_action_requires_current_company_and_reviewed_draft(self):
		from unittest.mock import Mock

		from taxmate.api import workflow

		dt = "UAE CT Filing Log"
		doc = Mock(company="Example", modified="revision", docstatus=0)
		doc.export_accountant_pack.return_value = {"pdf_attached": True}
		with (
			patch.object(workflow, "require_login"),
			patch.object(workflow, "require_company_entitlement"),
			patch.object(workflow, "require_register") as guard,
			patch.object(workflow, "get_default_company", return_value="Example"),
			patch.object(frappe, "get_doc", return_value=doc),
		):
			for action in ("submit", "cancel", "delete"):
				with self.assertRaises(frappe.ValidationError):
					workflow.worksheet(dt, "draft", "revision", action)
			with self.assertRaises(frappe.ValidationError):
				workflow.worksheet("Customer", "draft", "revision", "pack")
			with self.assertRaises(frappe.ValidationError):
				workflow.worksheet(dt, "draft", "stale", "pack")
			doc.docstatus = 1
			with self.assertRaises(frappe.ValidationError):
				workflow.worksheet(dt, "draft", "revision", "generate")
			doc.docstatus = 0
			doc.company = "Other"
			with self.assertRaises(frappe.PermissionError):
				workflow.worksheet(dt, "draft", "revision", "pack")
			doc.export_accountant_pack.assert_not_called()
			doc.generate.assert_not_called()
			doc.company = "Example"
			self.assertTrue(workflow.worksheet(dt, "draft", "revision", "pack")["pdf_attached"])
			self.assertTrue(workflow.worksheet(dt, "draft", "revision", "generate")["generated"])
			guard.assert_called_with(dt, "write")
			doc.check_permission.assert_called_with("write")


class TestRegistrationPeriod(TestCase):
	def test_whole_period_required(self):
		from datetime import date

		from taxmate.uae.onboarding import registration_covers

		first = date(2026, 1, 1)
		last = date(2026, 12, 31)
		args = ("100000000000002", "100000000000001")
		self.assertTrue(registration_covers(*args, "certificate", first, None, first, last))
		self.assertTrue(registration_covers(*args, "certificate", first, last, first, last))
		for certificate, start, end in (
			(" ", first, None),
			("cert", None, None),
			("cert", last, None),
			("cert", first, first),
		):
			self.assertFalse(registration_covers(*args, certificate, start, end, first, last))
