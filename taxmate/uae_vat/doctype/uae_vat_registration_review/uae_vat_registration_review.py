"""Dated assessment using reconciled supplies and forecast workpapers."""

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import getdate, today

from taxmate.uae_vat.utils.registration import screen


class UAEVATRegistrationReview(Document):
	def validate(self):
		frappe.has_permission("Company", "read", self.company, throw=True)
		if getdate(self.as_of) > getdate(today()) or not (self.source or "").strip():
			frappe.throw(_("Enter the assessment date and reconciliation reference."))
		try:
			self.update(screen(self.as_dict()))
		except ValueError:
			frappe.throw(_("Check the AED totals in both assessment windows."))
