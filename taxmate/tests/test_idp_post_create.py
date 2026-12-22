# Copyright (c) 2026, Ascra Technologies and contributors
# For license information, please see license.txt

"""What happens to a scanned draft after it is created: VAT reconcile, scan attach, tenancy.

Runs on the site's own UAE company and templates; skips where they are absent.
"""

from __future__ import annotations

import frappe
from frappe.tests import IntegrationTestCase

from taxmate.api.idp_desk import _attach_scan_file, _ensure_printed_vat, _reconcile_printed_totals

COMPANY = "Ascra Technology LLP"
VAT_TEMPLATE = "UAE VAT 5% - ATL"


class TestPostCreate(IntegrationTestCase):
	def setUp(self):
		if not frappe.db.exists("Company", COMPANY) or not frappe.db.exists(
			"Sales Taxes and Charges Template", VAT_TEMPLATE
		):
			self.skipTest("UAE demo company not installed")
		self.customer = [self._customer()]
		self.items = [self._service_item("TM-IDP-TEST-A"), self._service_item("TM-IDP-TEST-B")]

	@staticmethod
	def _service_item(code: str) -> str:
		if not frappe.db.exists("Item", code):
			group = frappe.db.get_value("Item Group", {"is_group": 0}, "name")
			frappe.get_doc(
				{
					"doctype": "Item",
					"item_code": code,
					"item_name": code,
					"item_group": group,
					"stock_uom": "Nos",
					"is_stock_item": 0,
					"is_fixed_asset": 0,
				}
			).insert(ignore_permissions=True)
		return code

	@staticmethod
	def _customer() -> str:
		name = frappe.db.get_value("Customer", {"customer_name": "TM IDP Test Customer"}, "name")
		if name:
			return name
		group = frappe.db.get_value("Customer Group", {"is_group": 0}, "name")
		territory = frappe.db.get_value("Territory", {"is_group": 0}, "name")
		return (
			frappe.get_doc(
				{
					"doctype": "Customer",
					"customer_name": "TM IDP Test Customer",
					"customer_group": group,
					"territory": territory,
					"custom_company": COMPANY,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def _draft(self, *, template: bool) -> str:
		from erpnext.controllers.accounts_controller import get_taxes_and_charges

		doc = frappe.get_doc(
			{
				"doctype": "Sales Invoice",
				"company": COMPANY,
				"customer": self.customer[0],
				"vat_emirate": "Dubai",
				"items": [
					{"item_code": self.items[0], "qty": 1, "rate": 2.50},
					{"item_code": self.items[1], "qty": 1, "rate": 4.00},
				],
			}
		)
		if template:
			doc.taxes_and_charges = VAT_TEMPLATE
			for row in get_taxes_and_charges("Sales Taxes and Charges Template", VAT_TEMPLATE):
				doc.append("taxes", row)
		doc.insert(ignore_permissions=True)
		return doc.name

	def _post_create(self, name: str, grand, vat) -> frappe._dict:
		_reconcile_printed_totals("Sales Invoice", name, grand, vat)
		_ensure_printed_vat("Sales Invoice", name, vat, grand)
		_reconcile_printed_totals("Sales Invoice", name, grand, vat)
		return frappe.get_doc("Sales Invoice", name)

	def test_gross_slip_with_template_is_not_taxed_twice(self):
		doc = self._post_create(self._draft(template=True), 6.50, 0.31)
		self.assertAlmostEqual(doc.grand_total, 6.50, places=2)
		self.assertAlmostEqual(doc.total_taxes_and_charges, 0.31, places=2)
		self.assertTrue(all(row.included_in_print_rate for row in doc.taxes))

	def test_gross_slip_without_template_gets_an_inclusive_row(self):
		doc = self._post_create(self._draft(template=False), 6.50, 0.31)
		self.assertAlmostEqual(doc.grand_total, 6.50, places=2)
		self.assertAlmostEqual(doc.total_taxes_and_charges, 0.31, places=2)

	def test_slip_without_vat_is_left_visible(self):
		name = self._draft(template=True)
		before = frappe.get_doc("Sales Invoice", name)
		doc = self._post_create(name, 6.50, 0)
		self.assertFalse(any(row.included_in_print_rate for row in doc.taxes))
		self.assertAlmostEqual(doc.grand_total, before.grand_total, places=2)

	def test_submitted_invoice_is_never_touched(self):
		name = self._draft(template=True)
		frappe.db.set_value("Sales Invoice", name, "docstatus", 1)
		self.assertFalse(_reconcile_printed_totals("Sales Invoice", name, 6.50, 0.31))

	def test_scan_file_is_attached_once_and_stays_private(self):
		name = self._draft(template=True)
		source = frappe.get_doc(
			{"doctype": "File", "file_name": "slip.txt", "content": b"slip", "is_private": 1}
		).insert(ignore_permissions=True)
		_attach_scan_file("Sales Invoice", name, source.file_url)
		_attach_scan_file("Sales Invoice", name, source.file_url)
		rows = frappe.get_all(
			"File",
			filters={"attached_to_doctype": "Sales Invoice", "attached_to_name": name},
			fields=["is_private"],
		)
		self.assertEqual(len(rows), 1)
		self.assertEqual(rows[0].is_private, 1)


class TestPartyRecordTenancy(IntegrationTestCase):
	def test_new_address_linking_two_companies_is_refused(self):
		from taxmate.uae.permissions import has_permission

		rows = frappe.get_all(
			"Supplier",
			filters={"custom_company": ["is", "set"]},
			fields=["name", "custom_company"],
			limit=200,
		)
		by_company: dict[str, str] = {}
		for row in rows:
			by_company.setdefault(row.custom_company, row.name)
		if len(by_company) < 2:
			self.skipTest("needs suppliers in two companies")
		(_, mine), (_, theirs) = list(by_company.items())[:2]
		doc = frappe.get_doc(
			{
				"doctype": "Address",
				"address_line1": "x",
				"city": "Dubai",
				"links": [
					{"link_doctype": "Supplier", "link_name": mine},
					{"link_doctype": "Supplier", "link_name": theirs},
				],
			}
		)
		self.assertFalse(has_permission(doc, "create", user="Guest"))

	def test_new_address_cannot_claim_another_companys_supplier(self):
		from taxmate.uae.validation import assign_address_contact_company

		rows = frappe.get_all(
			"Supplier",
			filters={"custom_company": ["is", "set"]},
			fields=["name", "custom_company"],
			limit=200,
		)
		companies = {row.custom_company for row in rows}
		if len(companies) < 2:
			self.skipTest("needs suppliers in two companies")
		theirs = rows[0]
		mine = next(c for c in companies if c != theirs.custom_company)
		doc = frappe.get_doc(
			{
				"doctype": "Address",
				"address_line1": "x",
				"city": "Dubai",
				"custom_company": mine,
				"links": [{"link_doctype": "Supplier", "link_name": theirs.name}],
			}
		)
		doc.set("__islocal", 1)  # as insert() marks it before validate
		with self.assertRaises(frappe.PermissionError):
			assign_address_contact_company(doc)

	def test_unstamped_address_cannot_link_two_companies(self):
		from taxmate.uae.validation import assign_address_contact_company

		rows = frappe.get_all(
			"Supplier",
			filters={"custom_company": ["is", "set"]},
			fields=["name", "custom_company"],
			limit=200,
		)
		by_company: dict[str, str] = {}
		for row in rows:
			by_company.setdefault(row.custom_company, row.name)
		if len(by_company) < 2:
			self.skipTest("needs suppliers in two companies")
		(company, mine), (_, theirs) = list(by_company.items())[:2]
		doc = frappe.get_doc(
			{
				"doctype": "Address",
				"address_line1": "x",
				"city": "Dubai",
				"links": [
					{"link_doctype": "Supplier", "link_name": mine},
					{"link_doctype": "Supplier", "link_name": theirs},
				],
			}
		)
		doc.set("__islocal", 1)
		with self.assertRaises(frappe.PermissionError):
			assign_address_contact_company(doc)

		single = frappe.get_doc(
			{
				"doctype": "Address",
				"address_line1": "x",
				"city": "Dubai",
				"links": [{"link_doctype": "Supplier", "link_name": mine}],
			}
		)
		single.set("__islocal", 1)
		assign_address_contact_company(single)
		self.assertEqual(single.custom_company, company)

	def test_saved_untagged_address_stays_denied(self):
		from taxmate.uae.permissions import has_permission

		supplier = frappe.get_all(
			"Supplier", filters={"custom_company": ["is", "set"]}, pluck="name", limit=1
		)
		if not supplier:
			self.skipTest("no tagged supplier")
		doc = frappe.get_doc(
			{
				"doctype": "Address",
				"name": "legacy-untagged",
				"address_line1": "x",
				"links": [{"link_doctype": "Supplier", "link_name": supplier[0]}],
			}
		)
		doc.flags.ignore_mandatory = True
		doc.is_new = lambda: False
		self.assertFalse(has_permission(doc, "write", user="Guest"))

	def test_saved_address_cannot_gain_another_companys_supplier(self):
		from taxmate.uae.validation import assign_address_contact_company

		rows = frappe.get_all(
			"Supplier",
			filters={"custom_company": ["is", "set"]},
			fields=["name", "custom_company"],
			limit=200,
		)
		mine = next((r for r in rows if r.custom_company == COMPANY), None)
		theirs = next((r for r in rows if r.custom_company != COMPANY), None)
		if not mine or not theirs:
			self.skipTest("needs suppliers in two companies")
		address = frappe.get_doc(
			{
				"doctype": "Address",
				"address_title": "TM link test",
				"address_line1": "x",
				"city": "Dubai",
				"state": "Dubai",
				"emirate": "Dubai",
				"country": "United Arab Emirates",
				"custom_company": COMPANY,
				"links": [{"link_doctype": "Supplier", "link_name": mine.name}],
			}
		).insert(ignore_permissions=True)
		address = frappe.get_doc("Address", address.name)
		address.append("links", {"link_doctype": "Supplier", "link_name": theirs.name})
		address._doc_before_save = frappe.get_doc("Address", address.name)
		with self.assertRaises(frappe.PermissionError):
			assign_address_contact_company(address)


class TestReadAccess(IntegrationTestCase):
	def test_another_users_scan_reads_as_missing(self):
		from taxmate.idp import scan as scan_mod

		if not frappe.db.exists("DocType", scan_mod.SCAN_DOCTYPE):
			self.skipTest("IDP is not installed")
		name = frappe.db.get_value(scan_mod.SCAN_DOCTYPE, {"user": ["not in", ["", "Guest"]]}, "name")
		if not name:
			self.skipTest("no scan on the site")
		frappe.set_user("Guest")
		try:
			with self.assertRaises(frappe.DoesNotExistError):
				scan_mod.assert_scan_access(name)
		finally:
			frappe.set_user("Administrator")

	def test_attachments_missing_and_forbidden_give_one_answer(self):
		from taxmate.api import attachments

		with self.assertRaises(frappe.PermissionError):
			attachments.get("Sales Invoice", "NO-SUCH-INVOICE-XYZ")

	def test_attachments_report_remove_and_visibility(self):
		from taxmate.api import attachments

		name = frappe.db.get_value("Sales Invoice", {"company": COMPANY}, "name")
		if not name:
			self.skipTest("no invoice")
		out = attachments.get("Sales Invoice", name)
		self.assertFalse(out["hidden"])
		self.assertIn("can_remove", out)

	def test_remove_refuses_a_file_on_another_document(self):
		from taxmate.api import attachments

		name = frappe.db.get_value("Sales Invoice", {"company": COMPANY}, "name")
		if not name:
			self.skipTest("no invoice")
		other = frappe.get_doc(
			{"doctype": "File", "file_name": "tm-other.txt", "content": b"other", "is_private": 1}
		).insert(ignore_permissions=True)
		try:
			with self.assertRaises(frappe.PermissionError):
				attachments.remove("Sales Invoice", name, other.name)
			self.assertTrue(frappe.db.exists("File", other.name))
		finally:
			frappe.delete_doc("File", other.name, force=True)

	def test_remove_deletes_only_this_documents_file(self):
		from taxmate.api import attachments

		name = frappe.db.get_value("Sales Invoice", {"company": COMPANY, "docstatus": 0}, "name")
		if not name:
			self.skipTest("no draft invoice")
		attached = frappe.get_doc(
			{
				"doctype": "File",
				"file_name": "tm-on-invoice.txt",
				"content": b"on-invoice",
				"is_private": 1,
				"attached_to_doctype": "Sales Invoice",
				"attached_to_name": name,
			}
		).insert(ignore_permissions=True)
		attachments.remove("Sales Invoice", name, attached.name)
		self.assertFalse(frappe.db.exists("File", attached.name))

	def test_party_links_missing_and_forbidden_give_one_answer(self):
		from taxmate.api import party_links

		with self.assertRaises(frappe.PermissionError):
			party_links.get("Supplier", "NO-SUCH-SUPPLIER-XYZ")
