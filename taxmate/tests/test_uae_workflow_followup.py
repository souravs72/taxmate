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


class TestGroupPortfolio(TestCase):
	def test_removed_member_cannot_be_hidden_by_edit(self):
		from taxmate.uae.permissions import _vat_members_accessible

		group = frappe._dict(
			doctype="UAE VAT Group", name="G", is_new=lambda: False, members=[frappe._dict(company="A")]
		)
		with patch.object(frappe, "get_all", return_value=["A", "B"]):
			self.assertTrue(_vat_members_accessible(group, ["A", "B"]))
			self.assertFalse(_vat_members_accessible(group, ["A"]))
		group.is_new = lambda: True
		self.assertTrue(_vat_members_accessible(group, ["A"]))
		self.assertFalse(_vat_members_accessible(group, ["B"]))

	def test_filing_follows_saved_group(self):
		from taxmate.uae.permissions import _vat_members_accessible

		doc = frappe._dict(doctype="UAE VAT 201 Filing Log", name="R", is_new=lambda: False, vat_group="G")
		with (
			patch.object(frappe.db, "get_value", return_value="G") as saved,
			patch.object(frappe, "get_all", return_value=["A", "B"]) as rows,
		):
			self.assertTrue(_vat_members_accessible(doc, ["A", "B"]))
			self.assertFalse(_vat_members_accessible(doc, ["A"]))
			rows.return_value = []
			self.assertFalse(_vat_members_accessible(doc, ["A", "B"]))
			doc.vat_group = None
			self.assertFalse(_vat_members_accessible(doc, ["A"]))
			saved.return_value = None
			self.assertTrue(_vat_members_accessible(doc, ["A"]))


class TestProviderEvidence(TestCase):
	def test_private_evidence_is_append_only(self):
		with (
			patch.object(frappe.db, "exists", side_effect=[None, "existing", None]),
			patch.object(frappe, "get_doc") as save,
			patch.object(frappe, "delete_doc") as delete,
		):
			for content in [b"one", b"one", b"two"]:
				e_invoice._archive_attachment(("UAE E-Invoice Log", "L"), "test.xml", content)
			created = [c.kwargs for c in save.call_args_list if c.kwargs]
			self.assertEqual([c["content"] for c in created], [b"one", b"two"])
			self.assertTrue(all(c["is_private"] for c in created))
			delete.assert_not_called()

	def test_retry_cannot_replace_the_payload_or_uuid(self):
		doc = frappe._dict(uae_e_invoice_log="L")
		log = Mock(uuid="original", payload="data")
		with (
			patch.object(frappe.db, "exists", return_value=True),
			patch.object(frappe, "get_doc", return_value=log),
		):
			for identity, payload in (("changed", "data"), ("original", "changed")):
				with self.assertRaises(frappe.ValidationError):
					e_invoice._get_or_create_log(doc, identity, payload)
			log.db_set.assert_not_called()

	def test_provider_files_cannot_be_detached_or_removed(self):
		from taxmate.uae.retention import protect_filing_evidence

		file = frappe._dict(attached_to_doctype="UAE E-Invoice Log", attached_to_name="LOG", is_private=1)
		self.assertRaises(frappe.ValidationError, protect_filing_evidence, file, "on_trash")
		change = frappe._dict(file, get_doc_before_save=lambda: file)
		protect_filing_evidence(change, "validate")
		for key, value in (("attached_to_name", "OTHER"), ("is_private", 0), ("content_hash", "other")):
			change = frappe._dict(file, get_doc_before_save=lambda: file)
			change[key] = value
			self.assertRaises(frappe.ValidationError, protect_filing_evidence, change, "validate")

	def test_uae_attachments_recheck_subscription_and_protect_log(self):
		from taxmate.api import attachments

		with (
			patch.object(attachments, "require_login"),
			patch.object(attachments, "assert_allowed_doctype"),
			patch.object(attachments, "require_company_entitlement") as entitlement,
		):
			self.assertRaises(frappe.PermissionError, attachments.upload, "UAE E-Invoice Log", "L")
			self.assertRaises(frappe.PermissionError, attachments.remove, "UAE E-Invoice Log", "L", "file")
			entitlement.side_effect = frappe.PermissionError
			self.assertRaises(frappe.PermissionError, attachments.get, "UAE Bad Debt Relief", "D")
			self.assertEqual(entitlement.call_count, 3)


class TestPlanChanges(TestCase):
	def test_readiness_rechecks_the_plan_even_without_dates(self):
		from taxmate.uae.readiness import get_uae_readiness_checklist

		with patch("taxmate.api.resource.assert_company_read", side_effect=frappe.PermissionError) as check:
			for period in (False, True):
				self.assertRaises(frappe.PermissionError, get_uae_readiness_checklist, "A", period)
				check.assert_called_with("A", portfolio=not period)

	def test_expired_plan_stops_register_metadata(self):
		from taxmate.api import list_view

		with (
			patch.object(list_view, "require_login"),
			patch.object(list_view, "assert_allowed_doctype"),
			patch(
				"taxmate.billing.entitlement.require_company_entitlement", side_effect=frappe.PermissionError
			),
		):
			self.assertRaises(frappe.PermissionError, list_view.list_view_spec, "UAE ESR Filing")
