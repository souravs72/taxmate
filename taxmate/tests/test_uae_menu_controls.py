from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch

import frappe

from taxmate.uae.permissions import has_permission
from taxmate.uae_corporate_tax.doctype.uae_related_party.uae_related_party import UAERelatedParty
from taxmate.uae_e_invoicing.doctype.uae_e_invoice_log.uae_e_invoice_log import UAEEInvoiceLog
from taxmate.uae_vat.doctype.uae_customs_declaration.uae_customs_declaration import UAECustomsDeclaration


class TestMenuControls(TestCase):
	def test_search_separates_setup_from_provider_settings(self):
		from taxmate.api.search import _nav_results

		for provider in (False, True):
			with patch("taxmate.setup.company_owner.is_app_provider", return_value=provider):
				routes = {row["route"] for row in _nav_results("asp", 100)}
				self.assertEqual("/tax-settings" in routes, provider)
				self.assertIn("/uae-readiness", {row["route"] for row in _nav_results("readiness", 100)})

	def test_related_party(self):
		doc = SimpleNamespace(company="A", party_type="Customer", party="Buyer", name="RP")
		with patch.object(frappe.db, "get_value", side_effect=["A", None]):
			UAERelatedParty.validate(doc)
		for company in ("B", None, ""):
			with (
				patch.object(frappe.db, "get_value", return_value=company),
				self.assertRaises(frappe.ValidationError),
			):
				UAERelatedParty.validate(doc)
		doc.party_type = "Director"
		with patch.object(frappe.db, "get_value") as lookup, self.assertRaises(frappe.ValidationError):
			UAERelatedParty.validate(doc)
		lookup.assert_not_called()

	def test_customs_links(self):
		doc = frappe._dict(company="A", supplier="Seller", purchase_invoice="PI")
		for supplier_company, invoice in [
			("B", None),
			("A", None),
			("A", frappe._dict(company="B", supplier="Seller")),
			("A", frappe._dict(company="A", supplier="Another")),
		]:
			with patch.object(
				frappe.db, "get_value", side_effect=["United Arab Emirates", supplier_company, invoice]
			):
				with self.assertRaises(frappe.ValidationError):
					UAECustomsDeclaration.validate(doc)

	@patch("taxmate.uae.permissions.is_app_provider", return_value=False)
	def test_clients_cannot_construct_or_delete_logs(self, provider):
		doc = SimpleNamespace(doctype="UAE E-Invoice Log", company="A")
		for role in ("owner", "accountant", "manager", "member"):
			with patch("taxmate.uae.permissions.client_role", return_value=role):
				for action in ("create", "delete", "submit", "rename", "cancel", "amend"):
					self.assertFalse(has_permission(doc, action, "client"))
				if role in ("manager", "member"):
					self.assertFalse(has_permission(doc, "write", "client"))

	def test_evidence_edit_preserves_original_transmission(self):
		doc = Mock(absence_reference="Case 1")
		doc.is_new.return_value = False
		previous = frappe._dict(status="Failed", uuid="one", asp_document_id=None)
		doc.get_doc_before_save.return_value = previous
		doc.meta.get_valid_columns.return_value = [
			"status",
			"uuid",
			"company",
			"payload",
			"absence_reference",
		]
		doc.has_value_changed.return_value = False
		UAEEInvoiceLog.validate(doc)
		for field in ("status", "uuid", "company", "payload"):
			doc.has_value_changed.side_effect = lambda key: key == field
			with self.assertRaises(frappe.PermissionError):
				UAEEInvoiceLog.validate(doc)
		doc.has_value_changed.side_effect = None
		for change in ({"status": "Accepted"}, {"asp_document_id": "id"}, {"uuid": None}):
			doc.get_doc_before_save.return_value = frappe._dict({**previous, **change})
			with self.assertRaises(frappe.PermissionError):
				UAEEInvoiceLog.validate(doc)
