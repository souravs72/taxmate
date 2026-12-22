# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import nowdate

from taxmate.uae.constants import UAE_COUNTRY
from taxmate.uae_vat.utils.late_filing import (
	NOT_LEGAL_ADVICE,
	NOTICE_SOURCES,
	_existing,
	days_late,
	notice_status,
)


class UAELateFilingNotice(Document):
	def validate(self):
		if frappe.db.get_value("Company", self.company, "country") != UAE_COUNTRY:
			frappe.throw(_("Late filing notices are only for UAE companies."))
		source = NOTICE_SOURCES.get(self.obligation)
		if not source or source[0] != self.source_doctype or not self.source_name:
			frappe.throw(_("Choose the filing that matches this obligation."))
		doctype, deadline, completion = source
		filing = frappe.db.get_value(
			doctype,
			self.source_name,
			list(dict.fromkeys(["company", "docstatus", deadline, completion])),
			as_dict=True,
			for_update=True,
		)
		if not filing or filing.company != self.company or filing.docstatus == 2:
			frappe.throw(_("Choose an active filing from this company."))
		if not self.flags.ignore_permissions:
			frappe.has_permission(doctype, "read", self.source_name, throw=True)
		if not filing.get(deadline):
			frappe.throw(_("The filing has no due date for this obligation."))
		existing = _existing(self.company, doctype, self.source_name, self.obligation, for_update=True)
		if existing and existing != self.name:
			frappe.throw(_("This filing already has a reminder for that obligation."))
		self.due_date = filing.get(deadline)
		cleared = bool(filing.get(completion))
		today = nowdate()
		self.days_late = 0 if cleared else days_late(self.due_date, today)
		self.status = notice_status(self.due_date, today, cleared=cleared)
		self.guidance = NOT_LEGAL_ADVICE
