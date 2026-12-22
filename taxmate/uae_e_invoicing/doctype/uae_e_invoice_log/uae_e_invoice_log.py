# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document

from taxmate.uae_e_invoicing.utils.mandate import get_retention_years


class UAEEInvoiceLog(Document):
	def validate(self):
		# Provider callbacks and generation update state directly. Form edits
		# may only record non-receipt against the original failed transmission.
		if self.is_new() and (self.flags.ignore_permissions or frappe.session.user == "Administrator"):
			return
		previous = self.get_doc_before_save()
		if (
			not previous
			or previous.status != "Failed"
			or not previous.uuid
			or previous.asp_document_id
			or not (self.absence_reference or "").strip()
			or any(
				self.has_value_changed(field)
				for field in self.meta.get_valid_columns()
				if field not in {"modified", "modified_by", "absence_reference"}
			)
		):
			frappe.throw(
				_("Only the non-receipt reference for a failed transmission can be recorded."),
				frappe.PermissionError,
			)

	def on_trash(self):
		if self.status not in ("Accepted", "Submitted"):
			return
		frappe.throw(
			_(
				"Do not delete a submitted or accepted e-invoice log. "
				"Keep the signed archive for at least {0} years."
			).format(get_retention_years()),
			title=_("E-Invoice Retention"),
		)
