"""ERPNext Create buttons must resolve on both the controller and the v16 mapper module.

Behaviour under test: taxmate.utils.erp_mapper.load_erp.
Existing tests: none. The user's request was to review Sales Order, Sales Invoice,
and Material Request errors and align them with Frappe.
"""

from __future__ import annotations

import unittest

from taxmate.utils.erp_mapper import load_erp

# The names the Sales Order, Sales Invoice, and Material Request actions call.
_MOVED = (
	("erpnext.stock.doctype.material_request.material_request", "make_purchase_order"),
	("erpnext.stock.doctype.material_request.material_request", "make_supplier_quotation"),
	("erpnext.stock.doctype.material_request.material_request", "make_request_for_quotation"),
	("erpnext.selling.doctype.sales_order.sales_order", "make_sales_invoice"),
	("erpnext.selling.doctype.sales_order.sales_order", "make_delivery_note"),
	("erpnext.accounts.doctype.sales_invoice.sales_invoice", "make_sales_return"),
	("erpnext.accounts.doctype.sales_invoice.sales_invoice", "make_delivery_note"),
)


class TestRequiredBy(unittest.TestCase):
	def test_past_delivery_date_moves_up_to_the_request_date(self):
		from taxmate.api.sales_order import _required_by_not_before_transaction

		class Bag(dict):
			def __getattr__(self, key):
				try:
					return self[key]
				except KeyError as exc:
					raise AttributeError(key) from exc

			def __setattr__(self, key, value):
				self[key] = value

		row = Bag(schedule_date="2026-11-06")
		later = Bag(schedule_date="2026-12-20")
		doc = Bag(transaction_date="2026-12-08", schedule_date=None, items=[row, later])
		_required_by_not_before_transaction(doc)
		self.assertEqual(row.schedule_date, "2026-12-08")
		self.assertEqual(later.schedule_date, "2026-12-20")
		self.assertEqual(str(doc.schedule_date), "2026-12-08")


class TestItemTaxRows(unittest.TestCase):
	def test_purchase_order_item_tax_rows_do_not_use_a_removed_method(self):
		import frappe

		from taxmate.api.resource import _append_item_tax_rows

		doc = frappe.new_doc("Purchase Order")
		_append_item_tax_rows(doc)


class TestErpMapper(unittest.TestCase):
	def test_create_buttons_resolve(self):
		for controller, name in _MOVED:
			fn = load_erp(controller, name)
			self.assertTrue(callable(fn), name)
