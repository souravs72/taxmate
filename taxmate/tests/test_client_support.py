"""A client chat must never follow a switch to another company or user."""

import json
import unittest
from unittest.mock import patch

import frappe
from frappe.flow import ToolContext

from taxmate.api import client_support as support


class TestSupportScope(unittest.TestCase):
	def setUp(self):
		self.ctx = ToolContext(session_id="chat", agent=support.AGENT, user="ca")
		self.enterContext(patch.object(support, "_", side_effect=lambda message: message))
		self.site = self.enterContext(patch.object(support, "frappe"))
		self.site.session.user = "ca"
		self.site.conf = {"taxmate_support_origin": "http://127.0.0.1:8001/"}
		self.site.cache.get_value.return_value = {"user": "ca", "company": "First"}
		self.site.PermissionError = frappe.PermissionError
		self.site.throw.side_effect = frappe.PermissionError
		self.enterContext(patch.object(support, "require_login"))
		self.enterContext(patch.object(support, "require_spa_role"))
		self.enterContext(patch.object(support, "require_company_entitlement"))
		self.permission = self.enterContext(patch.object(support, "assert_company_read"))
		self.active = self.enterContext(patch.object(support, "get_default_company", return_value="First"))

	def lookup(self):
		return support.check_client_record(ctx=self.ctx, doctype="Sales Invoice", reference="INV/001")

	def test_company_switched(self):
		self.active.return_value = "Second"
		with self.assertRaises(frappe.PermissionError):
			self.lookup()
		self.site.get_list.assert_not_called()

	def test_revoked_access(self):
		self.permission.side_effect = frappe.PermissionError
		with self.assertRaises(frappe.PermissionError):
			self.lookup()
		self.site.get_list.assert_not_called()

	def test_wrong_user_or_expired_session(self):
		for scope in (None, {"user": "other", "company": "First"}):
			self.site.cache.get_value.return_value = scope
			with self.assertRaises(frappe.PermissionError):
				self.lookup()
		self.site.get_list.assert_not_called()

	def test_exact_match_and_encoded_link(self):
		self.site.get_list.side_effect = [[frappe._dict(name="INV/001", outstanding_amount=0)], [], []]
		row = self.lookup()
		self.assertEqual(
			self.site.get_list.call_args_list[0].kwargs["filters"], {"company": "First", "name": "INV/001"}
		)
		self.assertEqual(row["url"], "http://127.0.0.1:8001/taxmate/invoices/INV%2F001")
		self.assertEqual(row["outstanding_amount"], 0)
		self.assertIn("Whether the client paid is unknown", row["payment_evidence"])

	def test_open_invoice_uses_verified_data(self):
		self.site.as_json.side_effect = json.dumps
		self.site.get_list.side_effect = [[frappe._dict(name="INV/001", outstanding_amount=0)], [], []]
		with patch("frappe.flow.api.api.screen_result") as send:
			support.page_result("chat", "token", "/invoices/INV%2F001", "untrusted page text")
		page = json.loads(send.call_args.kwargs["screen"])
		self.assertNotIn("visible_text", page)
		self.assertEqual(page["record"]["outstanding_amount"], 0)
		self.assertEqual(self.site.get_list.call_args_list[0].kwargs["filters"]["name"], "INV/001")
		self.site.has_permission.assert_any_call("Flow Session", "write", "chat", throw=True)

	def test_screen_context_blocked_after_company_change(self):
		self.active.return_value = "Second"
		with patch("frappe.flow.api.api.screen_result") as send, self.assertRaises(frappe.PermissionError):
			support.page_result("chat", "token", "/customers", "confidential")
		send.assert_not_called()
