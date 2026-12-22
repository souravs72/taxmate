import unittest
from types import SimpleNamespace

import frappe

from taxmate.uae_e_invoicing.doctype.uae_incoming_invoice.uae_incoming_invoice import _vat_id
from taxmate.uae_e_invoicing.utils.pint_ae import _party
from taxmate.uae_e_invoicing.utils.transaction_data import UAETransactionData, valid_seller_tin


class TestCommercialSeller(unittest.TestCase):
	def test_tin_and_vat(self):
		for value in ["100000000", "2000000000", "100000000000003", "1" + chr(0x0661) * 9, ""]:
			self.assertFalse(valid_seller_tin(value))
		self.assertTrue(valid_seller_tin("1000000000"))
		party = _party(dict(name="Seller", tin="1000000000"))
		self.assertEqual(party["PartyTaxScheme"], dict(CompanyID="1000000000", TaxScheme={"ID": "TAX"}))
		self.assertIsNone(_vat_id(party))
		vat = _party(dict(name="Seller", trn="100000000000003"))
		self.assertEqual(_vat_id(vat), "100000000000003")
		self.assertEqual(
			_vat_id({"PartyTaxScheme": [party["PartyTaxScheme"], vat["PartyTaxScheme"]]}), "100000000000003"
		)

	def test_non_vat_seller(self):
		t = object.__new__(UAETransactionData)
		t.company = frappe._dict(
			default_currency="AED", uae_non_vat_tin="1000000000", uae_peppol_id="1000000000"
		)
		t.doc = SimpleNamespace(
			doctype="Sales Invoice", taxes=[], items=[frappe._dict(is_exempt=1)], get=lambda key: None
		)
		t.errors = []
		t._check_company()
		self.assertEqual(t.errors, [])
		self.assertEqual(t.get_document_type_code(), "480")
		t.doc.get = lambda key: key == "is_return"
		self.assertEqual(t.get_document_type_code(), "81")
		t.doc.items = [frappe._dict(is_zero_rated=1)]
		t.doc.taxes = [frappe._dict(tax_amount=5)]
		t.company.tax_id = "100000000000003"
		t.company.uae_peppol_id = "1000000001"
		t._check_company()
		self.assertEqual(len(t.errors), 4)

	def test_ambiguous_buyer(self):
		scheme = {"CompanyID": "100000000000003", "TaxScheme": {"ID": "VAT"}}
		for payload in [[scheme, scheme], ["not a scheme"], {}, {"CompanyID": "100000000000004"}]:
			self.assertIsNone(_vat_id({"PartyTaxScheme": payload}))
