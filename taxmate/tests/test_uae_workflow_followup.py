from datetime import date
from unittest import TestCase
from unittest.mock import Mock, patch

import frappe

from taxmate.uae.readiness import _suggested_period
from taxmate.uae_e_invoicing.background_jobs.retry import retry_failed_e_invoices
from taxmate.uae_e_invoicing.utils import e_invoice
from taxmate.uae_vat.utils import late_filing


class TestTransmissionReconciliation(TestCase):
	def setUp(self):
		self.log = frappe._dict(
			name="LOG",
			company="A",
			reference_doctype="Sales Invoice",
			reference_name="SI",
			asp_document_id="provider",
			uuid="one",
			status="Submitted",
		)

	def test_terminal_and_reassigned_references(self):
		for change in (
			{"status": "Accepted"},
			{"status": "Rejected"},
			{"status": "Cancelled"},
			{"company": "B"},
			{"reference_name": "SI2"},
			{"uuid": "two"},
		):
			current = frappe._dict({**self.log, **change})
			with (
				patch.object(frappe.db, "get_values", return_value=["LOG"]),
				patch.object(frappe, "get_doc", return_value=current),
				patch.object(e_invoice, "_valid_reference", return_value=True),
			):
				self.assertIsNone(e_invoice.apply_status_update("provider", "Failed", expected=self.log))

	def test_poll_does_not_report_unapplied_status(self):
		self.log.check_permission = Mock()
		with (
			patch.object(frappe, "get_doc", return_value=self.log),
			patch.object(frappe.db, "get_value", return_value="A"),
			patch.object(e_invoice, "get_api") as api,
			patch.object(e_invoice, "apply_status_update") as apply,
		):
			api.return_value.get_document_status.return_value = {"status": "accepted"}
			for matched, result in ((None, None), ("different", None), ("LOG", "Accepted")):
				apply.return_value = matched
				self.assertEqual(e_invoice.sync_status_from_asp("LOG"), result)
			self.log.status = "Cancelled"
			self.assertIsNone(e_invoice.sync_status_from_asp("LOG"))
			self.assertEqual(api.return_value.get_document_status.call_count, 3)

	def test_retry_isolates_errors_and_never_posts_a_provider_id(self):
		rows = [frappe._dict({**self.log, "name": key, "status": "Failed"}) for key in ("wrong", "bad", "ok")]
		rows[0].company = "B"
		with (
			patch.object(frappe, "db", Mock()) as db,
			patch.object(frappe, "get_all", return_value=rows),
			patch.object(frappe, "get_doc", return_value=frappe._dict(company="A", docstatus=1)),
			patch.object(e_invoice, "is_e_invoice_applicable", return_value=True),
			patch.object(e_invoice, "sync_status_from_asp", side_effect=[ValueError(), "Submitted"]) as sync,
			patch.object(e_invoice, "generate_and_submit") as generate,
			patch.object(frappe, "log_error"),
		):
			retry_failed_e_invoices()
			self.assertEqual([c.args[0] for c in sync.call_args_list], ["bad", "ok"])
			generate.assert_not_called()
			db.rollback.assert_called_once()
			db.commit.assert_called_once()


class TestFilingUpdates(TestCase):
	@patch("frappe.utils.today", return_value="2026-12-22")
	def test_suggested_period(self, today):
		for frequency, first, expected in (
			(None, None, None),
			("Quarterly", None, None),
			("Monthly", None, {"start": "2026-11-01", "end": "2026-11-30"}),
			("Quarterly", date(2026, 2, 1), {"start": "2026-08-01", "end": "2026-10-31"}),
		):
			with patch.object(frappe.db, "get_value", return_value=(frequency, first)):
				self.assertEqual(_suggested_period("A"), expected)

	def test_postponed_and_filed(self):
		doc = frappe._dict(
			doctype="UAE VAT 201 Filing Log", company="A", name="RET", filing_due_date="2027-01-01"
		)
		with (
			patch.object(late_filing, "_existing", return_value="NOTICE"),
			patch("frappe.utils.nowdate", return_value="2026-12-22"),
			patch.object(frappe.db, "set_value") as write,
		):
			for doc.docstatus, expected in [(0, "Upcoming"), (1, "Cleared"), (2, "Cleared")]:
				late_filing.refresh_source_notices(doc)
				values = write.call_args.args[2]
				self.assertEqual((values["status"], values["days_late"]), (expected, 0))


class TestReviewedRevision(TestCase):
	def test_changed_record_needs_a_new_review(self):
		from taxmate.api.workflow import _reviewed_document

		record = frappe._dict(modified="2026-12-21 17:00:00")
		with patch.object(frappe, "get_doc", return_value=record) as load:
			self.assertIs(_reviewed_document("UAE ESR Filing", "ESR", record.modified), record)
			load.assert_called_once_with("UAE ESR Filing", "ESR", for_update=True)
			with self.assertRaises(frappe.TimestampMismatchError):
				_reviewed_document("UAE ESR Filing", "ESR", "2026-11-01 10:00:00")
