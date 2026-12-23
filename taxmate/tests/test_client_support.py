"""A client chat must never follow a switch to another company or user."""

import json
import unittest
from unittest.mock import patch

import frappe
from frappe.flow import ToolContext

from taxmate.api import client_support as support


class TestSupportScope(unittest.TestCase):
	def setUp(self):
		self.enterContext(patch.object(support, "grant_id", return_value="test"))
		self.ctx = ToolContext(session_id="chat", agent=support.AGENT, user="ca")
		self.enterContext(patch.object(support, "_", side_effect=lambda message: message))
		self.site = self.enterContext(patch.object(support, "frappe"))
		self.site.session.user = "ca"
		self.site.conf = {"taxmate_support_origin": "http://127.0.0.1:8001/"}
		self.site.cache.get_value.return_value = {"user": "ca", "company": "First", "grant": "test"}
		self.site.PermissionError = frappe.PermissionError
		self.site.throw.side_effect = frappe.PermissionError
		self.enterContext(patch.object(support, "require_login"))
		self.enterContext(patch.object(support, "require_spa_role"))
		self.enterContext(patch.object(support, "require_company_entitlement"))
		self.permission = self.enterContext(patch.object(support, "assert_company_read"))
		self.active = self.enterContext(patch.object(support, "get_default_company", return_value="First"))

	def lookup(self):
		return support.check_client_record(ctx=self.ctx, doctype="Sales Invoice", reference="INV/001")

	def test_replaced_company_grant_invalidates_existing_chat(self):
		self.site.cache.get_value.return_value["grant"] = "previous"
		with self.assertRaises(frappe.PermissionError):
			self.lookup()
		self.site.get_list.assert_not_called()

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
		for scope in (None, {"user": "other", "company": "First", "grant": "test"}):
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

	def test_portfolio_screen_does_not_send_other_clients(self):
		page = support._page(
			self.ctx, "First", "/clients", "Second client private data", "month", "", details=True
		)
		self.assertEqual(page, {"path": "/clients"})

	def test_screen_context_blocked_after_company_change(self):
		self.active.return_value = "Second"
		with patch("frappe.flow.api.api.screen_result") as send, self.assertRaises(frappe.PermissionError):
			support.page_result("chat", "token", "/customers", "confidential")
		send.assert_not_called()

	def test_owner_performance(self):
		self.assertIsNone(support._performance(None))
		self.assertEqual(
			support._performance({"revenue": 0, "expenses": 20}),
			{"revenue": 0, "expenses": 20, "net_profit": -20, "net_margin_percent": None},
		)
		self.assertEqual(
			support._performance({"revenue": 50000, "expenses": 28862.79}),
			{"revenue": 50000, "expenses": 28862.79, "net_profit": 21137.21, "net_margin_percent": 42.27},
		)

	def test_owner_context_uses_only_selected_filters(self):
		self.site.as_json.side_effect = json.dumps
		request = self.site.local.request
		request.host = "localhost:8001"
		request.referrer = "http://localhost:8001/taxmate?period=quarter&cc=Main%20-%20F&secret=private"
		ctx = ToolContext(session_id="chat", agent=support.OWNER, user="ca")
		with patch.object(support, "_summary", return_value={"currency": "AED"}) as summary:
			memory = support._owner_page_memory(ctx, "First")
		summary.assert_called_once_with("First", "quarter", "Main - F", details=False)
		self.assertIn("AED", memory)
		self.assertNotIn("private", memory)
		for ref in ("", "https://other.example/taxmate", "http://localhost:8001/desk"):
			request.referrer = ref
			self.assertEqual(support._owner_page_memory(ctx, "First"), "")

	def test_owner_cannot_reuse_accountant_agent_or_review_books(self):
		self.site.cache.get_value.return_value = {
			"user": "ca",
			"company": "First",
			"grant": "test",
			"agent": support.OWNER,
		}
		with self.assertRaises(frappe.PermissionError):
			self.lookup()
		ctx = ToolContext(session_id="chat", agent=support.OWNER, user="ca")
		with self.assertRaises(frappe.PermissionError):
			support.review_books(ctx=ctx)

	def test_owner_role_rechecked_on_lookup(self):
		self.site.cache.get_value.return_value = {
			"user": "ca",
			"company": "First",
			"grant": "test",
			"agent": support.OWNER,
		}
		ctx = ToolContext(session_id="chat", agent=support.OWNER, user="ca")
		with patch.object(support, "require_spa_role", side_effect=frappe.PermissionError) as check:
			with self.assertRaises(frappe.PermissionError):
				support.business_summary(ctx=ctx)
		check.assert_called_once_with("owner")

	def test_agent_retention_compatibility(self):
		self.site.conf["taxmate_support_flow_model"] = "test"
		for native in (True, False):
			with patch.object(support, "_native_retention", return_value=native), patch.object(
				support, "Agent"
			) as agent:
				support.agents()
				self.assertEqual(agent.call_count, 2)
				for call in agent.call_args_list:
					self.assertEqual(call.kwargs.get("session_retention_days"), 1 if native else None)
				if native:
					support.purge_expired_support_chats()
					self.site.get_all.assert_not_called()

	def test_legacy_cleanup_rechecks_idle_chats(self):
		self.site.conf["taxmate_support_flow_model"] = "test"
		self.site.get_all.return_value = ["active", "expired"]
		self.site.db.get_value.side_effect = [None, "expired"]
		with patch.object(support, "_native_retention", return_value=False):
			support.purge_expired_support_chats()
		filters = self.site.get_all.call_args.kwargs["filters"]
		self.assertEqual(filters["agent"], ["in", [support.AGENT, support.OWNER]])
		self.assertEqual(filters["modified"][0], "<")
		self.site.delete_doc.assert_called_once_with("Flow Session", "expired", delete_permanently=True)

	def test_agent_selection(self):
		self.site.get_roles.return_value = []
		for roles, agent in [(["owner"], support.OWNER), (["accountant"], support.AGENT)]:
			with patch.object(support, "spa_roles_of", return_value=roles):
				self.assertEqual(support._agent(), agent)

	def test_owner_balances_keep_customer_and_supplier_amounts_distinct(self):
		data = {
			"currency": "AED",
			"cost_center": None,
			"period": {"key": "month"},
			"pnl": None,
			"bank": None,
			"flows": {"received": None},
			"ageing": {
				"receivable": {"total": 100, "overdue": 36},
				"payable": {"total": 42, "overdue": 0, "due_soon": 42},
			},
		}
		with patch("taxmate.api.owner_dashboard.get_owner_dashboard", return_value=data) as dashboard:
			result = support._summary("First", "month", details=False)
		dashboard.assert_called_once_with(period="month", company="First", cost_center=None)
		self.assertIsNone(result["due next 7 days from customers"])
		self.assertEqual(result["due next 7 days to suppliers"], 42)
		self.assertEqual(result["total overdue from customers"], 36)
		self.assertEqual(result["total overdue to suppliers"], 0)
		self.assertEqual(result["total outstanding from customers"], 100)
		self.assertEqual(result["total outstanding to suppliers"], 42)
		self.assertIsNone(result["bank_and_cash_today"])
		self.assertIsNone(result["performance"])
		self.assertIsNone(result["period_totals"]["received"])

	def test_foreign_cost_center_stops_before_dashboard(self):
		self.site.get_list.return_value = []
		with patch("taxmate.api.owner_dashboard.get_owner_dashboard") as dashboard:
			with self.assertRaises(frappe.PermissionError):
				support._summary("First", "quarter", "Foreign")
			dashboard.assert_not_called()
		self.assertEqual(
			self.site.get_list.call_args.kwargs["filters"], {"company": "First", "name": "Foreign"}
		)
