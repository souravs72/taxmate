import csv
import io
from unittest import TestCase
from unittest.mock import patch

import frappe

from taxmate.uae.filing import is_accountant_pack
from taxmate.uae.permissions import _ct_members_accessible
from taxmate.uae_corporate_tax.utils.ct_export import _adjustments_csv
from taxmate.uae_vat.utils import late_filing, vat_201_export


class TestFilingPacks(TestCase):
	def test_pack_tag_survives_renaming_and_recognises_legacy_files(self):
		file = frappe._dict(file_name="acknowledgement.pdf")
		self.assertFalse(is_accountant_pack(file))
		file.attached_to_field = "taxmate_accountant_pack"
		self.assertTrue(is_accountant_pack(file))
		for prefix in ("CT-worksheet-", "VAT201-invoices-", "VAT201-customs-", "CT-adjustments-"):
			self.assertTrue(is_accountant_pack(frappe._dict(file_name=prefix + "demo.csv")))

	def test_ct_csv_keeps_signed_amounts_numeric_and_notes_as_text(self):
		row = frappe._dict(adjustment_type="Deduction", category="Other", amount=-20.5, notes="=1+1")
		rows = list(csv.reader(io.StringIO(_adjustments_csv(frappe._dict(adjustments=[row])))))
		self.assertEqual(rows[1], ["Deduction", "Other", "-20.5", "'=1+1"])

	def test_vat_csv_escapes_user_entered_references(self):
		doc = frappe._dict(company="Demo", period_start="2026-01-01", period_end="2026-03-31")
		with patch.object(
			vat_201_export, "list_period_customs", return_value=[dict(declaration_number="@A")]
		):
			rows = list(csv.reader(io.StringIO(vat_201_export._customs_csv(doc))))
			self.assertEqual(rows[1][3], "'@A")

	def test_consolidated_history_requires_current_member_grants(self):
		doc = frappe._dict(name="CT", is_new=lambda: False)
		with patch.object(frappe, "get_all", return_value=["Parent", "Member"]) as stored:
			self.assertTrue(_ct_members_accessible(doc, ["Parent", "Member"]))
			self.assertFalse(_ct_members_accessible(doc, ["Parent"]))
			stored.return_value = []
			self.assertTrue(_ct_members_accessible(doc, ["Parent"]))
			doc.group_members = [frappe._dict(entity="Member")]
			self.assertFalse(_ct_members_accessible(doc, ["Parent"]))
			doc.is_new = lambda: True
			self.assertTrue(_ct_members_accessible(doc, ["Member", "Parent"]))

	def test_cancelled_sources_only_clear_existing_notices(self):
		source = frappe._dict(
			company="Demo",
			name="L",
			docstatus=2,
			filing_due_date="2026-01-01",
			notification_due_date="2023-06-30",
			report_due_date="2023-12-31",
		)
		with (
			patch.object(frappe.db, "exists", return_value=True),
			patch.object(frappe, "get_all", return_value=[source]),
			patch.object(late_filing, "_existing", return_value="N") as existing,
			patch.object(frappe.db, "set_value") as write,
			patch.object(frappe, "get_doc") as create,
		):
			self.assertEqual(late_filing.sync_late_filing_notices(), 4)
			for call in write.call_args_list:
				self.assertEqual(call.args[2]["status"], "Cleared")
				self.assertEqual(call.args[2]["days_late"], 0)
			existing.return_value = None
			self.assertEqual(late_filing.sync_late_filing_notices(), 0)
			create.assert_not_called()

	def test_taxable_use_bounds(self):
		from taxmate.uae_vat.utils.special_regimes import valid_taxable_use

		for value in (0, "0.1", 99.99, 100):
			self.assertTrue(valid_taxable_use(value))
		for value in (None, "", True, -0.1, 100.01, "nan", "inf", 10**400):
			self.assertFalse(valid_taxable_use(value))

	def test_file_creation_requires_private_content_and_parent(self):
		from taxmate.uae.evidence import save_file

		for body, name, private in ((b"", "A", 1), (b"data", "", 1), (b"data", "A", 0)):
			self.assertRaises(
				frappe.ValidationError,
				save_file,
				"test.csv",
				body,
				"UAE CT Filing Log",
				name,
				is_private=private,
			)

	def test_change_log_dates_and_history(self):
		from taxmate.uae_compliance.doctype.uae_ubo_register.uae_ubo_register import UAEUBORegister

		row = frappe._dict(name="entry", change_date="2026-01-01", reported_to_authority_on="2025-12-31")
		doc = frappe._dict(change_log=[row], beneficial_owners=[])
		doc.get_doc_before_save = lambda: frappe._dict(beneficial_owners=[], change_log=[row])
		with (
			patch(
				"taxmate.uae_compliance.doctype.uae_ubo_register.uae_ubo_register.get_compliance_settings",
				return_value=frappe._dict(),
			),
			patch(
				"taxmate.uae_compliance.doctype.uae_ubo_register.uae_ubo_register.today",
				return_value="2026-01-05",
			),
		):
			self.assertRaises(frappe.ValidationError, UAEUBORegister._recompute_change_log, doc)
			row.reported_to_authority_on = "2026-01-06"
			self.assertRaises(frappe.ValidationError, UAEUBORegister._recompute_change_log, doc)
			row.reported_to_authority_on = "2026-01-02"
			UAEUBORegister._recompute_change_log(doc)
			self.assertEqual(row.status, "Compliant")
			row.change_date = "2026-02-01"
			self.assertRaises(frappe.ValidationError, UAEUBORegister._recompute_change_log, doc)
		doc.change_log = []
		self.assertRaises(frappe.ValidationError, UAEUBORegister._validate_owner_rows, doc)
