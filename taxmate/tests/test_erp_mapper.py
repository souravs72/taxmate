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


class TestErpMapper(unittest.TestCase):
	def test_create_buttons_resolve(self):
		for controller, name in _MOVED:
			fn = load_erp(controller, name)
			self.assertTrue(callable(fn), name)
