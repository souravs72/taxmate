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
		self.other = frappe.db.get_value("Company", {"name": ["!=", self.company]}, "name")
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
