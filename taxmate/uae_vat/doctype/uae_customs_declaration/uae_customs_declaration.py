# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document

from taxmate.uae.constants import UAE_COUNTRY
from taxmate.uae_vat.utils.period_lock import validate_period_lock


class UAECustomsDeclaration(Document):
	def validate(self):
		country = frappe.db.get_value("Company", self.company, "country")
		if country != UAE_COUNTRY:
			frappe.throw(
				_("UAE Customs Declaration is only for companies in {0}.").format(UAE_COUNTRY),
				title=_("Not a UAE Company"),
			)
		if self.supplier and frappe.db.get_value("Supplier", self.supplier, "custom_company") != self.company:
			frappe.throw(_("Choose a supplier from this company."))
		if self.purchase_invoice:
			invoice = frappe.db.get_value(
				"Purchase Invoice", self.purchase_invoice, ["company", "supplier"], as_dict=True
			)
			if not invoice or invoice.company != self.company:
				frappe.throw(_("Choose a purchase invoice from this company."))
			if self.supplier and self.supplier != invoice.supplier:
				frappe.throw(_("The supplier must match the purchase invoice."))
		if self.get("landed_cost_voucher") and frappe.db.exists("DocType", "Landed Cost Voucher"):
			if (
				frappe.db.get_value("Landed Cost Voucher", self.landed_cost_voucher, "company")
				!= self.company
			):
				frappe.throw(_("Choose a landed cost voucher from this company."))
		validate_period_lock(self)

	def before_cancel(self):
		validate_period_lock(self)
