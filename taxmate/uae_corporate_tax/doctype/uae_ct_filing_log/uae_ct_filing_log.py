# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

"""UAE CT Filing Log — worksheet and audit lock for Corporate Tax."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, flt, getdate, now_datetime

from taxmate.uae import filing
from taxmate.uae.validation import normalize_trn
from taxmate.uae_corporate_tax.utils.corporate_tax import (
	compute_ct,
	filing_deadline_status,
	filing_due_date,
	get_ct_settings,
)
from taxmate.uae_corporate_tax.utils.eligibility import valid_ct_number


class UAECTFilingLog(Document):
	def before_insert(self):
		self._copy_elections_from_settings_if_unset()

	def before_update_after_submit(self):
		filing.protect(self)

	def validate(self):
		if getdate(self.period_end) < getdate(self.period_start):
			frappe.throw(_("Period End cannot be before Period Start."))
		if cint(self.elect_small_business_relief) and cint(self.elect_qfzp):
			frappe.throw(_("Small Business Relief and QFZP cannot be elected in the same tax period."))
		for row in self.adjustments or []:
			if flt(row.amount) < 0:
				frappe.throw(_("Adjustment amounts cannot be negative."))
		self.filing_due_date = filing_due_date(self.period_end, self.company)
		self._set_company_trn()
		settings = get_ct_settings(self.company)
		lead_days = cint(settings.get("reminder_days") or 30)
		self.deadline_status = filing_deadline_status(
			self.filing_due_date, self.docstatus, lead_days=lead_days
		)
		self._assert_unique_period()
		filing.protect(self)

	def before_cancel(self):
		filing.check_correction(self)

	def before_submit(self):
		filing.confirm(self)
		self._assert_no_overlapping_filed_period()
		self.filed_on = now_datetime()
		self.filed_by = frappe.session.user
		self.deadline_status = "Filed"

	def on_submit(self):
		_close_filing_todos(self.name)

	@frappe.whitelist(methods=["POST"])
	def generate(self):
		"""(Re-)compute the CT worksheet from GL + adjustments + elections.

		Only usable while the log is a Draft. Once submitted, the document is
		locked by Frappe's own docstatus mechanism — correct it via Cancel +
		Amend, not by trying to regenerate a filed return in place.
		"""
		self.check_permission("write")
		filing.check_filing_access(self)
		if self.docstatus != 0:
			frappe.throw(_("This filing is already submitted. Amend it instead of regenerating it in place."))

		result = self._refresh()
		filing.prepare(self)
		self.save()
		return result

	@frappe.whitelist(methods=["POST"])
	def export_accountant_pack(self):
		from taxmate.uae_corporate_tax.utils.ct_export import export_accountant_pack

		self.check_permission("write")
		filing.check_filing_access(self)
		if self.docstatus == 0:
			filing.verify(self)
		else:
			frappe.throw(_("Use the original archived pack for this historical filing."))
		return export_accountant_pack(self)

	def _refresh(self):
		self._set_company_trn(required=True)
		settings = get_ct_settings(self.company)

		adjustments = [
			{
				"adjustment_type": row.adjustment_type,
				"category": row.category,
				"amount": row.amount,
				"notes": row.notes,
			}
			for row in (self.adjustments or [])
		]
		if self.elect_qfzp:
			previous = frappe.get_all(
				self.doctype,
				filters={"company": self.company, "docstatus": 1, "period_end": ["<", self.period_start]},
				fields=["regime"],
				order_by="period_end desc",
				limit=4,
			)
			if any(row.regime == "QFZP (de minimis failed)" for row in previous):
				frappe.throw(_("Free-zone status was lost within the last four tax periods."))
		result = compute_ct(
			review=self.as_dict(),
			company=self.company,
			period_start=self.period_start,
			period_end=self.period_end,
			adjustments=adjustments,
			elect_sbr=cint(self.elect_small_business_relief),
			elect_qfzp=cint(self.elect_qfzp),
			settings=settings,
		)
		self.filing_due_date = result.get("filing_due_date") or self.filing_due_date
		self.regime = result["regime"]
		self.revenue = result["revenue"]
		self.expenses = result["expenses"]
		self.accounting_profit = result["accounting_profit"]
		self.taxable_profit = result["taxable_profit"]
		self.tax_payable = result["tax_payable"]
		self.interest_addback = result["interest_addback"]
		self.foreign_tax_paid = result["foreign_tax_paid"]
		self.source_credit_cap = result["source_credit_cap"]
		for row, limit in zip(self.credit_sources or [], result["credit_limits"], strict=True):
			row.credit_limit = limit
		self.qualifying_revenue = result["qualifying_revenue"]
		self.non_qualifying_revenue = result["non_qualifying_revenue"]
		self.unclassified_revenue = result["unclassified_revenue"]
		self.de_minimis_limit = result["de_minimis_limit"]
		self.de_minimis_passed = cint(result["de_minimis_passed"])
		self.generated_on = now_datetime()
		return result

	def _assert_unique_period(self) -> None:
		existing = frappe.db.get_value(
			"UAE CT Filing Log",
			{
				"company": self.company,
				"period_start": self.period_start,
				"period_end": self.period_end,
				"docstatus": ["!=", 2],
				"name": ["!=", self.name or ""],
			},
			"name",
		)
		if existing:
			frappe.throw(
				_("CT Filing Log {0} already covers this company and period.").format(existing),
				title=_("Duplicate CT Period"),
			)

	def _assert_no_overlapping_filed_period(self) -> None:
		overlap = frappe.db.sql(
			"""
			select name from `tabUAE CT Filing Log`
			where company = %s and docstatus = 1 and name != %s
				and period_start <= %s and period_end >= %s
			limit 1 for update
			""",
			(self.company, self.name or "", self.period_end, self.period_start),
		)
		if overlap:
			frappe.throw(
				_(
					"Submitted CT Filing Log {0} already covers overlapping dates. "
					"Cancel that filing before submitting another return for the same books."
				).format(overlap[0][0]),
				title=_("Overlapping CT Period"),
			)

	def _set_company_trn(self, required: bool = False) -> None:
		settings = get_ct_settings(self.company)
		trn = normalize_trn(settings.get("ct_trn")) or ""
		vat = normalize_trn(frappe.db.get_value("Company", self.company, "tax_id"))
		start, end = settings.get("ct_effective_from"), settings.get("ct_effective_until")
		valid = (
			valid_ct_number(trn, vat)
			and settings.get("ct_certificate")
			and start
			and getdate(start) <= getdate(self.period_start)
			and (not end or getdate(end) >= getdate(self.period_end))
		)
		self.company_trn = trn if valid else None
		if required and (not valid or not settings.get("ct_scope")):
			frappe.throw(
				_(
					"Set the separate Corporate Tax TRN, certificate reference, effective dates and taxpayer classification in UAE CT Settings."
				)
			)

	def _copy_elections_from_settings_if_unset(self) -> None:
		"""Seed elections from settings only when both checks are still off."""
		if self.generated_on:
			return
		if cint(self.elect_small_business_relief) or cint(self.elect_qfzp):
			return
		settings = get_ct_settings(self.company)
		self.elect_small_business_relief = cint(settings.get("elect_small_business_relief") or 0)
		self.elect_qfzp = cint(settings.get("elect_qfzp") or 0)


def _close_filing_todos(name: str) -> None:
	for todo in frappe.get_all(
		"ToDo",
		filters={"reference_type": "UAE CT Filing Log", "reference_name": name, "status": "Open"},
		pluck="name",
	):
		frappe.db.set_value("ToDo", todo, "status", "Closed")
