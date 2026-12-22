# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt, getdate, today

from taxmate.uae.constants import UAE_COUNTRY
from taxmate.uae_vat.utils.period_lock import validate_period_lock
from taxmate.uae_vat.utils.special_regimes import bad_debt_eligible


class UAEBadDebtRelief(Document):
	def before_insert(self):
		if self.amended_from:
			# Evidence on the cancelled claim remains bound to its original document.
			self.evidence = None

	def validate(self):
		if frappe.db.get_value("Company", self.company, "country") != UAE_COUNTRY:
			frappe.throw(_("Bad-debt relief is only for UAE companies."))
		validate_period_lock(self, self.claim_date or self.write_off_date)
		if not self.sales_invoice:
			frappe.throw(_("Select a sales invoice."))
		frappe.has_permission("Sales Invoice", "read", self.sales_invoice, throw=True)
		invoice = frappe.db.get_value(
			"Sales Invoice",
			self.sales_invoice,
			[
				"company",
				"docstatus",
				"due_date",
				"outstanding_amount",
				"party_account_currency",
				"base_net_total",
				"base_total_taxes_and_charges",
			],
			as_dict=True,
			for_update=True,
		)
		if not invoice:
			frappe.throw(_("Sales Invoice {0} was not found.").format(self.sales_invoice))
		if invoice.company != self.company:
			frappe.throw(_("Invoice {0} belongs to {1}.").format(self.sales_invoice, invoice.company))
		_assert_one_active_claim(self)
		if invoice.docstatus != 1:
			frappe.throw(_("Relief can only be claimed against a submitted Sales Invoice."))
		if not self.due_date and invoice.due_date:
			self.due_date = invoice.due_date
		defaults = _relief_defaults(self.sales_invoice, invoice)
		if not self.taxable_amount:
			self.taxable_amount = defaults["taxable_amount"]
		if not self.vat_amount:
			self.vat_amount = defaults["vat_amount"]
		if self._action == "submit":
			if not (
				self.notification_date
				and (self.notification_reference or "").strip()
				and (self.prior_vat_reference or "").strip()
				and self.supply_date
				and self.claim_date
			):
				frappe.throw(
					_(
						"Record the date of supply, claim date, original return and customer notification evidence."
					)
				)
			if not (
				getdate(self.supply_date)
				<= getdate(self.write_off_date)
				<= getdate(self.notification_date)
				<= getdate(self.claim_date)
				<= getdate(today())
			):
				frappe.throw(_("Check supply, write-off, notification and claim dates."))
			if (
				invoice.party_account_currency != "AED"
				or not 0 < flt(self.vat_amount) <= flt(self.unpaid_vat) <= flt(defaults["vat_amount"])
				or not 0 < flt(self.taxable_amount) <= flt(defaults["taxable_amount"])
			):
				frappe.throw(
					_("Reconcile the AED claim to unpaid output tax and the original taxable supply.")
				)
		if flt(self.vat_amount) <= 0:
			frappe.throw(_("Output VAT to relieve must be greater than zero."))

	def before_submit(self):
		if not bad_debt_eligible(self.supply_date, self.claim_date):
			frappe.throw(
				_("Claim date must be more than six months after supply."),
				title=_("Bad-Debt Waiting Period"),
			)
		if not self.evidence or not frappe.db.exists(
			"File",
			{
				"file_url": self.evidence,
				"is_private": 1,
				"attached_to_doctype": self.doctype,
				"attached_to_name": self.name,
			},
		):
			frappe.throw(_("Attach private write-off evidence to the saved claim before submitting."))

	def before_cancel(self):
		validate_period_lock(self, self.claim_date or self.write_off_date)


def _assert_one_active_claim(doc) -> None:
	existing = frappe.db.get_value(
		"UAE Bad Debt Relief",
		{
			"sales_invoice": doc.sales_invoice,
			"docstatus": ["<", 2],
			"name": ["!=", doc.name or ""],
		},
		"name",
		for_update=True,
	)
	if existing:
		frappe.throw(
			_("Bad-debt relief {0} already covers invoice {1}. Cancel or amend that claim first.").format(
				existing, doc.sales_invoice
			)
		)


def _relief_defaults(sales_invoice, invoice) -> dict:
	"""Use the margin that hit Box 1 when the invoice was a margin-scheme supply."""
	if frappe.db.has_column("Sales Invoice Item", "uae_is_margin_scheme"):
		row = frappe.db.sql(
			"""
			select sum(ifnull(uae_margin_amount, 0)) as taxable_amount,
				sum(ifnull(uae_margin_vat, 0)) as vat_amount
			from `tabSales Invoice Item`
			where parent = %s and ifnull(uae_is_margin_scheme, 0) = 1
			""",
			sales_invoice,
			as_dict=True,
		)
		margin = row[0] if row else {}
		if flt(margin.get("taxable_amount")) or flt(margin.get("vat_amount")):
			return {
				"taxable_amount": flt(margin.get("taxable_amount")),
				"vat_amount": flt(margin.get("vat_amount")),
			}
	vat = frappe.db.sql(
		"""select sum(base_tax_amount) from `tabSales Taxes and Charges`
		where parent=%s and parenttype='Sales Invoice' and account_head in
		(select account from `tabUAE VAT Account` where parent=%s)""",
		(sales_invoice, invoice.company),
	)[0][0]
	return {
		"taxable_amount": invoice.base_net_total,
		"vat_amount": flt(vat),
	}
