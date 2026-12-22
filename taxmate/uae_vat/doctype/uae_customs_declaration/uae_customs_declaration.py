# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document

from taxmate.uae.constants import UAE_COUNTRY
from taxmate.uae_vat.utils.period_lock import validate_period_lock
from taxmate.uae_vat.utils.source_documents import require_source


class UAECustomsDeclaration(Document):
	def validate(self):
		country = frappe.db.get_value("Company", self.company, "country")
		if country != UAE_COUNTRY:
			frappe.throw(
				_("UAE Customs Declaration is only for companies in {0}.").format(UAE_COUNTRY),
				title=_("Not a UAE Company"),
			)
		if self.purchase_invoice:
			require_source("Purchase Invoice", self.purchase_invoice, self.company)
		if self.get("landed_cost_voucher"):
			require_source("Landed Cost Voucher", self.landed_cost_voucher, self.company)
		validate_period_lock(self)

	def before_cancel(self):
		validate_period_lock(self)
