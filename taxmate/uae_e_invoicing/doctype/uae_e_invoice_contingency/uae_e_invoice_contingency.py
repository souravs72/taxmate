# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import get_datetime, getdate, now_datetime

from taxmate.uae.calendar import working_date
from taxmate.uae.filing import holidays
from taxmate.uae_e_invoicing.constants import CONTINGENCY_REPORT_DAYS


class UAEEInvoiceContingency(Document):
	def validate(self):
		if not self.started_on:
			return
		start = getdate(self.started_on)
		legacy = start < getdate("2026-10-01")
		self.report_due = (
			working_date(start, CONTINGENCY_REPORT_DAYS, holidays(self.company, start)) if legacy else None
		)
		if self.reported_to_fta and not self.reported_on:
			self.reported_on = now_datetime()
		if self.ended_on and (not legacy or self.reported_to_fta):
			self.status = "Closed"
		elif self.status == "Closed" and not (self.ended_on and self.reported_to_fta):
			frappe.throw(_("Check recovery and any historical reporting requirements."))
		if self.ended_on and get_datetime(self.ended_on) < get_datetime(self.started_on):
			frappe.throw(_("Downtime Ended cannot be before Downtime Started."))
