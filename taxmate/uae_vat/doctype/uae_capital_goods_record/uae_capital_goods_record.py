# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt

from taxmate.uae.constants import UAE_COUNTRY
from taxmate.uae_vat.constants.special_regimes import CAPITAL_GOODS_THRESHOLD_AED
from taxmate.uae_vat.utils.special_regimes import capital_adjustment_years, valid_taxable_use


class UAECapitalGoodsRecord(Document):
	def validate(self):
		if frappe.db.get_value("Company", self.company, "country") != UAE_COUNTRY:
			frappe.throw(_("Capital goods records are only for UAE companies."))
		if not valid_taxable_use(self.intended_taxable_use_percent):
			frappe.throw(_("Enter intended taxable use from 0 to 100%."))
		if flt(self.cost_excluding_vat) <= 0 or flt(self.vat_amount) < 0:
			frappe.throw(_("Enter a positive cost and a non-negative VAT amount."))
		self.adjustment_years = capital_adjustment_years(self.asset_class)
		if flt(self.cost_excluding_vat) < CAPITAL_GOODS_THRESHOLD_AED and not self.below_threshold:
			frappe.throw(
				_(
					"Cost {0} is below the FTA capital-assets threshold of AED {1}. "
					"Tick Below Threshold only if this is a memo, not a scheme asset."
				).format(self.cost_excluding_vat, CAPITAL_GOODS_THRESHOLD_AED)
			)
		if not self.asset and not self.purchase_invoice:
			frappe.throw(_("Link an Asset or the Purchase Invoice that acquired it."))
		for doctype, name in (("Asset", self.asset), ("Purchase Invoice", self.purchase_invoice)):
			if not name:
				continue
			frappe.has_permission(doctype, "read", name, throw=True)
			if frappe.db.get_value(doctype, name, "company") != self.company:
				frappe.throw(_("Select a source from this company."), frappe.PermissionError)
