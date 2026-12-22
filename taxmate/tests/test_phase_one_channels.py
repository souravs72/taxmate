"""Synthetic integrations. Never contact payment, filing or OCR providers."""

import unittest
from unittest.mock import patch

import frappe

from taxmate.billing.payment import on_payment_entry_submit
from taxmate.billing.settlement import settled
from taxmate.setup.channels import before_job
from taxmate.uae_e_invoicing.utils import e_invoice


class TestSettlement(unittest.TestCase):
	def setUp(self):
		self.pending = dict(
			company="Client",
			operator="Operator",
			amount="99.00",
			cycle="Monthly",
			plan="starter",
			gateway="Test",
			invoice="SI",
			request="PR",
			customer="Customer",
			currency="AED",
		)
		self.invoice = frappe._dict(
			name="SI",
			company="Operator",
			customer="Customer",
			docstatus=1,
			status="Paid",
			grand_total=99,
			currency="AED",
			outstanding_amount=0,
			custom_taxmate_company="Client",
			custom_taxmate_plan="starter",
			custom_taxmate_billing_cycle="Monthly",
		)
		self.request = frappe._dict(
			name="PR",
			docstatus=1,
			company="Operator",
			party="Customer",
			reference_doctype="Sales Invoice",
			reference_name="SI",
			grand_total=99,
			currency="AED",
			payment_gateway_account="Test",
		)

	def test_reject_nonmatching_or_partial_evidence(self):
		self.assertTrue(settled(self.pending, self.invoice, self.request, "Operator"))
		for row in (self.invoice, self.request, self.pending):
			for field in row:
				with self.subTest(field=field), patch.dict(row, {field: "other"}):
					self.assertFalse(settled(self.pending, self.invoice, self.request, "Operator"))
		for amount in ("0", "-10", "NaN", None):
			self.assertFalse(
				settled(dict(self.pending, amount=amount), self.invoice, self.request, "Operator")
			)
		self.assertFalse(settled({}, self.invoice, self.request, "Operator"))
		self.assertFalse(settled(self.pending, self.invoice, None, "Operator"))

	def test_callback_consumes_checkout_only_once(self):
		sub = frappe._dict(
			name="subscription", billing_customer="Customer", pending_checkout=frappe.as_json(self.pending)
		)
		entry = frappe._dict(
			docstatus=1,
			payment_type="Receive",
			party_type="Customer",
			party="Customer",
			company="Operator",
			references=[
				frappe._dict(reference_doctype="Sales Invoice", reference_name="SI", allocated_amount=99)
			],
		)

		def lookup(dt, *args, **kwargs):
			self.assertTrue(kwargs["for_update"])
			return {
				"Sales Invoice": self.invoice,
				"Payment Request": self.request,
				"TaxMate Company Subscription": sub,
			}[dt]

		def update(dt, name, key, value):
			self.assertEqual(
				(dt, name, key), ("TaxMate Company Subscription", "subscription", "pending_checkout")
			)
			sub[key] = value

		with (
			patch("taxmate.billing.entitlement.billing_company", return_value="Operator"),
			patch.object(frappe.db, "get_value", side_effect=lookup),
			patch.object(frappe.db, "set_value", side_effect=update),
			patch("taxmate.billing.payment.activate_subscription") as activate,
		):
			self.invoice.outstanding_amount = 1
			on_payment_entry_submit(entry)
			activate.assert_not_called()
			self.invoice.outstanding_amount = 0
			on_payment_entry_submit(entry)
			on_payment_entry_submit(entry)
			activate.assert_called_once_with(
				"Client", "starter", "Monthly", sales_invoice="SI", payment_request="PR"
			)
			self.assertIsNone(sub.pending_checkout)


class TestBoundChannels(unittest.TestCase):
	def test_queued_delivery_checks_recipient(self):
		with patch(
			"taxmate.setup.channels.client_role",
			side_effect=lambda user: "clerk" if user == "member" else None,
		):
			self.assertRaises(
				frappe.PermissionError,
				before_job,
				"frappe.desk.query_report.run_export_query_job",
				{"user_email": "member"},
			)
			with patch.object(frappe.db, "get_value", return_value="member"):
				self.assertRaises(
					frappe.PermissionError,
					before_job,
					"frappe.core.doctype.prepared_report.prepared_report.generate_report",
					{"prepared_report": "P"},
				)

	def test_callback_never_selects_arbitrary_log(self):
		with (
			patch.object(frappe.db, "get_values", return_value=["A", "B"]),
			patch.object(frappe, "get_doc") as get,
		):
			self.assertIsNone(e_invoice.apply_status_update("duplicate", "accepted", verified_callback=True))
			get.assert_not_called()

	def test_callback_worker_binds_both_records(self):
		log = frappe._dict(
			name="log",
			status="Accepted",
			company="A",
			reference_doctype="Sales Invoice",
			reference_name="SI",
			asp_document_id="provider",
		)
		with (
			patch.object(frappe, "get_doc", return_value=log),
			patch.object(frappe.db, "get_value", return_value="A") as company,
			patch.object(e_invoice, "get_api") as api,
			patch.object(e_invoice, "_replace_attachment") as attach,
		):
			args = ("log", "A", "provider", "Sales Invoice", "SI")
			self.assertRaises(
				frappe.PermissionError, e_invoice._fetch_verified_callback, "log", "B", *args[2:]
			)
			company.return_value = "B"
			self.assertRaises(frappe.PermissionError, e_invoice._fetch_verified_callback, *args)
			api.assert_not_called()
			company.return_value = "A"
			api.return_value.get_document_xml.return_value = b"<test/>"
			api.return_value.get_document_pdf.return_value = b"demo"
			e_invoice._fetch_verified_callback(*args)
			self.assertEqual(attach.call_count, 4)

	def test_unsigned_webhook_stops_before_inserting(self):
		from werkzeug.test import EnvironBuilder
		from werkzeug.wrappers import Request

		from taxmate.uae_e_invoicing.utils import webhook

		request = Request(
			EnvironBuilder(
				method="POST", json={"event": "invoice.accepted", "document_id": "demo"}
			).get_environ()
		)
		with (
			patch.object(frappe.local, "request", request, create=True),
			patch.object(frappe.local, "response", frappe._dict()),
			patch.object(frappe, "get_cached_doc") as settings,
			patch.object(frappe, "get_doc") as create,
		):
			settings.return_value.get_password.return_value = "demo"
			self.assertFalse(webhook.uae_e_invoice_webhook()["ok"])
			self.assertEqual(frappe.local.response.http_status_code, 401)
			create.assert_not_called()
