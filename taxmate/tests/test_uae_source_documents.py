import unittest
from unittest.mock import patch

import frappe

from taxmate.uae_vat.utils.source_documents import require_source


class TestSourceDocuments(unittest.TestCase):
	def test_missing_or_cross_company_source(self):
		with patch.object(frappe.db, "get_value", return_value=None) as lookup:
			with self.assertRaises(frappe.PermissionError):
				require_source("Purchase Invoice", "PI-1", "A")
			lookup.assert_called_once_with(
				"Purchase Invoice", {"name": "PI-1", "company": "A"}, ["name"], as_dict=True
			)

	def test_missing_scope_does_not_query(self):
		with patch.object(frappe.db, "get_value") as lookup:
			for name, company in (("", "A"), ("SI-1", "")):
				with self.assertRaises(frappe.PermissionError):
					require_source("Sales Invoice", name, company)
			lookup.assert_not_called()

	def test_record_permissions(self):
		doc = frappe._dict(name="SI-1", due_date="2026-03-12")
		with (
			patch.object(frappe.db, "get_value", return_value=doc),
			patch.object(frappe, "has_permission", side_effect=[False, True]) as check,
		):
			with self.assertRaises(frappe.PermissionError):
				require_source("Sales Invoice", doc.name, "A")
			self.assertEqual(require_source("Sales Invoice", doc.name, "A", ("due_date",)), doc)
			check.assert_called_with("Sales Invoice", "read", doc=doc.name)
