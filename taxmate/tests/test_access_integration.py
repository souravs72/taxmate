"""Rollback-only tests for an initialized TaxMate site with two companies."""

import unittest
import uuid
from unittest.mock import patch

import frappe
from frappe.permissions import add_user_permission

from taxmate.api import assignments, attachments, printing, resource, users, workflow
from taxmate.api.mobile_auth import has_mobile_access
from taxmate.setup.access import client_role, company_grants
from taxmate.setup.spa_roles import apply_spa_role
from taxmate.utils.company import get_default_company, set_active_company


class TestCompanyBoundary(unittest.TestCase):
	def setUp(self):
		self.original_user = frappe.session.user
		frappe.set_user("Administrator")
		self.identities = {"Administrator"}
		# Savepoint rollback alone leaves queued after-commit session revocations.
		for name in ("after_commit", "before_commit", "after_rollback", "before_rollback"):
			self.enterContext(patch.object(frappe.db, name, type(getattr(frappe.db, name))()))
		self.savepoint = "tm_" + uuid.uuid4().hex
		frappe.db.savepoint(self.savepoint)
		self.addCleanup(self.restore)
		self.company = get_default_company()
		if not self.company:
			self.skipTest("Select an operator company")
		self.other = frappe.db.get_value(
			"Company",
			{
				"name": [
					"not in",
					[self.company, frappe.db.get_single_value("TaxMate Settings", "platform_company") or ""],
				]
			},
			"name",
		)
		if not self.other:
			self.skipTest("Requires a second company")

	def restore(self):
		frappe.set_user("Administrator")
		frappe.db.rollback(save_point=self.savepoint)
		for user in self.identities:
			frappe.clear_cache(user=user)
		frappe.set_user(self.original_user)

	def identity(self, role):
		frappe.set_user("Administrator")
		email = f"tm-{uuid.uuid4().hex}@example.com"
		self.identities.add(email)
		frappe.get_doc(doctype="User", email=email, first_name="Test", send_welcome_email=0).insert()
		apply_spa_role(email, role)
		self.assertEqual(client_role(email), role)
		return email

	def assign(self, company, user):
		frappe.set_user("Administrator")
		set_active_company(company)
		original = assignments.get_assignment(company)
		if original["current"]:
			self.identities.add(original["current"])
		args = (company, user, original["current"], original["modified"], "Isolation test")
		assignments.assign_accountant(*args)
		self.assertRaises(frappe.TimestampMismatchError, assignments.assign_accountant, *args)

	def test_staff_document_permissions(self):
		for role in ("manager", "clerk", "viewer"):
			user = self.identity(role)
			self.assertFalse(has_mobile_access(user))
			add_user_permission("Company", self.company, user, ignore_permissions=True)
			self.assertRaises(
				frappe.PermissionError,
				add_user_permission,
				"Company",
				self.other,
				user,
				ignore_permissions=True,
			)
			frappe.set_user(user)
			self.assertTrue(has_mobile_access(user))
			self.assertEqual(get_default_company(), self.company)
			self.assertRaises(frappe.PermissionError, assignments.get_assignment, self.company)
			for dt, action, expected in (
				("Sales Order", "read", True),
				("Sales Order", "submit", role == "manager"),
				("Sales Invoice", "write", role != "viewer"),
				("Sales Invoice", "submit", False),
				("Journal Entry", "write", False),
				("UAE CT Filing Log", "read", False),
			):
				doc = frappe.get_doc(doctype=dt, company=self.company, name="Test")
				self.assertEqual(
					bool(frappe.has_permission(dt, action, doc=doc)), expected, (role, dt, action)
				)
			self.assertFalse(frappe.has_permission("Company", "read", self.other))

	def test_transfer_preserves_other_client(self):
		first, second = self.identity("accountant"), self.identity("accountant")
		self.assign(self.company, first)
		self.assign(self.other, first)
		frappe.set_user(first)
		set_active_company(self.company)
		self.assertEqual(set(company_grants(first)), {self.company, self.other})
		self.assertRaises(frappe.PermissionError, assignments.get_assignment, self.company)
		self.assertRaises(frappe.PermissionError, resource.get, "Company", self.other)
		from taxmate.api.notifications import _visible
		from taxmate.api.search import _in_active_company

		self.assertEqual(_visible("Company", [self.company, self.other]), {self.company})
		hits = [{"type": "document", "doctype": "Company", "name": c} for c in (self.company, self.other)]
		self.assertEqual(_in_active_company(hits), hits[:1])
		from taxmate.api import mobile, mobile_auth

		device = mobile._clean_device("fixture", "Integration", "android", "1")
		digest = mobile_auth.hash_token(mobile._issue(first, device)["token"])
		self.assertTrue(mobile_auth._load_device(digest))
		self.assign(self.company, second)
		self.assertIsNone(mobile_auth._load_device(digest))
		frappe.set_user(first)
		self.assertEqual(company_grants(first), [self.other])
		self.assertFalse(frappe.has_permission("Company", "read", self.company))
		self.assertRaises(frappe.PermissionError, set_active_company, self.company)
		self.assertTrue(frappe.has_permission("Company", "read", self.other))
		self.assertEqual(company_grants(second), [self.company])
		for action in (
			resource.get,
			attachments.get,
			printing._assert_can_print,
			workflow.get_document_transitions,
		):
			self.assertRaises(frappe.PermissionError, action, "Company", self.company)
		frappe.set_user(second)
		self.assertEqual(get_default_company(), self.company)
		self.assertFalse(frappe.has_permission("Company", "read", self.other))

	def test_owner_assigns_staff_only(self):
		from taxmate.setup.access import principals
		from taxmate.setup.access_rules import STAFF

		owners = principals(self.company, "owner")
		if len(owners) != 1:
			self.skipTest("Select a company with one owner")
		owner = next(iter(owners))
		member = self.identity("clerk")
		add_user_permission("Company", self.company, member, ignore_permissions=True)
		frappe.set_user(owner)
		for role in ("accountant", "owner", ["manager", "clerk"]):
			self.assertRaises(frappe.PermissionError, users.set_user_role, member, spa_roles=role)
		for role in STAFF:
			changed = users.set_user_role(member, spa_role=role)
			self.assertEqual(changed["spa_role"], role)
			self.assertEqual(company_grants(member), [self.company])
		self.assertRaises(frappe.PermissionError, assignments.get_assignment, self.company)

	def test_transfer_withdraws_only_affected_draft_reviews(self):
		from taxmate.uae.filing import CT, VAT

		rows = [
			frappe._dict(name="prepared", prepared_by="former", reviewed_by="owner"),
			frappe._dict(name="reviewed", prepared_by="owner", reviewed_by="former"),
			frappe._dict(name="other", prepared_by="owner", reviewed_by="next"),
		]
		with (
			patch.object(frappe.db, "get_values", return_value=rows) as read,
			patch.object(frappe.db, "set_value") as update,
		):
			assignments._invalidate_drafts(self.company, "former")
		self.assertEqual({call.args[0] for call in read.call_args_list}, {CT, VAT})
		for call in read.call_args_list:
			self.assertTrue(call.kwargs["for_update"])
			self.assertEqual(call.kwargs["filters"], {"company": self.company, "docstatus": 0})
		self.assertEqual(update.call_count, 4)
		for call in update.call_args_list:
			dt, name, fields = call.args
			self.assertNotEqual(name, "other")
			self.assertIsNone(fields["reviewed_by"])
			self.assertIsNone(fields["review_snapshot"])
			self.assertEqual("prepared_by" in fields, name == "prepared")
			if dt == VAT:
				self.assertEqual(fields["status"], "Draft")

	def test_owner_limits_and_manager_enforcement(self):
		from taxmate.api.delegation import before_submit, get_limits, set_limits
		from taxmate.setup.access import principals

		owners = principals(self.company, "owner")
		if len(owners) != 1:
			self.skipTest("Requires one owner")
		manager = self.identity("manager")
		add_user_permission("Company", self.company, manager, ignore_permissions=True)
		frappe.set_user(next(iter(owners)))
		current = get_limits(self.company)
		args = (self.company, current["revision"], "100", "80", "40")
		self.assertEqual(set_limits(*args)["limits"]["sales"], "100")
		self.assertRaises(frappe.TimestampMismatchError, set_limits, *args)
		frappe.set_user(manager)
		self.assertRaises(frappe.PermissionError, set_limits, *args)
		doc = frappe._dict(doctype="Sales Order", company=self.company, base_grand_total=100)
		before_submit(doc)
		doc.base_grand_total = 101
		self.assertRaises(frappe.PermissionError, before_submit, doc)
		self.assertRaises(frappe.PermissionError, users.set_user_role, manager, spa_role="owner")

	def test_delayed_job_and_chat_cannot_survive_reassignment(self):
		from taxmate.api.client_support import AGENT, check_session
		from taxmate.idp.jobs import run_scan_job
		from taxmate.setup.channels import before_job, check_job, job_context
		from taxmate.uae_e_invoicing.utils.e_invoice import process_queued

		first, second = self.identity("accountant"), self.identity("accountant")
		self.assign(self.company, first)
		frappe.set_user(first)
		context = job_context(self.company)
		check_job(context, self.company)
		self.assertRaises(
			frappe.PermissionError, before_job, "frappe.desk.query_report.run_export_query_job", {}
		)
		cache_key = "taxmate_support:" + self.savepoint
		frappe.cache.set_value(
			cache_key,
			dict(user=first, agent=AGENT, company=self.company, grant=context["grant"]),
			expires_in_sec=60,
		)
		self.addCleanup(frappe.cache.delete_value, cache_key)
		self.assign(self.company, second)
		self.assign(self.company, first)
		frappe.set_user(first)
		self.assertNotEqual(context, job_context(self.company))
		self.assertRaises(frappe.PermissionError, check_job, context, self.company)
		self.assertRaises(frappe.PermissionError, check_session, self.savepoint)
		row = frappe._dict(
			user=first, company=self.company, file_url="/private/files/qa", target_doctype="Sales Invoice"
		)
		with (
			patch("taxmate.idp.scan.assert_scan_access", return_value=row),
			patch("taxmate.idp.scan.file_sha256") as read,
		):
			self.assertRaises(
				frappe.PermissionError, run_scan_job, "qa", row.file_url, row.target_doctype, first, context
			)
			read.assert_not_called()
		from unittest.mock import MagicMock

		invoice = MagicMock(company=self.company, docstatus=1)
		invoice.get.return_value = "Queued"
		with (
			patch("frappe.get_doc", return_value=invoice),
			patch("taxmate.uae_e_invoicing.utils.e_invoice.is_e_invoice_applicable", return_value=True),
			patch("taxmate.uae_e_invoicing.utils.e_invoice.generate_and_submit") as send,
		):
			self.assertRaises(frappe.PermissionError, process_queued, "qa", "Sales Invoice", context)
			send.assert_not_called()

	def test_delegation_requires_both_role_and_direct_grant(self):
		from taxmate.setup.spa_roles import ASSIGNMENT_ROLE

		email = f"tm-operator-{uuid.uuid4().hex}@example.com"
		self.identities.add(email)
		doc = frappe.get_doc(
			doctype="User", email=email, first_name="Operator", send_welcome_email=0
		).insert()
		doc.add_roles(ASSIGNMENT_ROLE)
		frappe.set_user(email)
		self.assertRaises(frappe.PermissionError, assignments.get_assignment, self.company)
		frappe.set_user("Administrator")
		add_user_permission("Company", self.company, email, ignore_permissions=True, hide_descendants=1)
		frappe.set_user(email)
		self.assertEqual(assignments.delegated_companies(email), [self.company])
		self.assertIn("modified", assignments.get_assignment(self.company))
		self.assertRaises(frappe.PermissionError, assignments.get_assignment, self.other)
		self.assertRaises(frappe.PermissionError, users._require_provider)

	def test_staff_cannot_run_filing_reports(self):
		from taxmate.api import catalog_reports
		from taxmate.api.reports import assert_allowed_report

		for role in ("clerk", "manager", "viewer"):
			user = self.identity(role)
			add_user_permission("Company", self.company, user, ignore_permissions=True)
			frappe.set_user(user)
			names = {row["report"] for row in catalog_reports()}
			self.assertFalse(any(name.startswith("UAE ") for name in names))
			self.assertNotIn("EmaraTax Export", names)
			self.assertRaises(frappe.PermissionError, assert_allowed_report, "UAE VAT 201")

	def test_catalog_and_portfolio_recheck_entitlement_per_company(self):
		from taxmate.api.clients_dashboard import _readable_companies
		from taxmate.api.resource import assert_company_read
		from taxmate.setup.channels import _guard_action, visible_actions

		user = self.identity("accountant")
		self.assign(self.company, user)
		self.assign(self.other, user)
		frappe.set_user(user)
		set_active_company(self.company)
		with patch("taxmate.billing.entitlement.company_may_access", return_value=True):
			self.assertEqual(set(_readable_companies()), {self.company, self.other})
			self.assertRaises(frappe.PermissionError, assert_company_read, self.other)
			self.assertIn("clients_dashboard", visible_actions())
			self.assertRaises(
				frappe.PermissionError, _guard_action, "taxmate.api.users.invite_user", "accountant"
			)
		with patch("taxmate.billing.entitlement.company_may_access", side_effect=lambda c: c == self.company):
			self.assertEqual(_readable_companies(), [self.company])
		with patch("taxmate.billing.entitlement.company_may_access", return_value=False):
			self.assertEqual(_readable_companies(), [])
			self.assertNotIn("clients_dashboard", visible_actions())
			self.assertIn("switch_company", visible_actions())
			self.assertRaises(
				frappe.PermissionError, _guard_action, "taxmate.api.resource.insert", "accountant"
			)

	def test_transaction_links_follow_active_company(self):
		from taxmate.setup.access import validate_commercial_links

		user = self.identity("clerk")
		add_user_permission("Company", self.company, user, ignore_permissions=True)
		frappe.set_user(user)
		order = frappe.get_doc(
			doctype="Sales Order",
			company=self.company,
			customer="Party",
			selling_price_list="Standard Selling",
			items=[{"item_code": "Product"}, {"item_code": "Product"}],
		)
		quote = frappe.get_doc(
			doctype="Quotation", company=self.company, quotation_to="Customer", party_name="Party"
		)
		ownership = {"Customer": self.company, "Item": None}

		def master_rows(doctype, **kwargs):
			return [
				frappe._dict(name=name, custom_company=ownership[doctype])
				for name in kwargs["filters"]["name"][1]
			]

		with (
			patch("taxmate.utils.company.get_default_company", return_value=self.company),
			patch("frappe.get_all", side_effect=master_rows),
		):
			validate_commercial_links(order)
			validate_commercial_links(quote)
			ownership["Item"] = self.other
			self.assertRaises(frappe.PermissionError, validate_commercial_links, order)
			ownership["Item"] = self.company
			for company in (self.other, None):
				ownership["Customer"] = company
				self.assertRaises(frappe.PermissionError, validate_commercial_links, order)
				self.assertRaises(frappe.PermissionError, validate_commercial_links, quote)
