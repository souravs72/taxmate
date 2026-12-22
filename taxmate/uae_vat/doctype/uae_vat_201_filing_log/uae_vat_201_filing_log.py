# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import add_days, cint, getdate, now_datetime

from taxmate.uae import filing
from taxmate.uae.validation import normalize_trn, validate_trn
from taxmate.uae_vat.constants.tenancy import AUDIT_VAT201_FIELDS
from taxmate.uae_vat.utils.vat_201 import (
	append_vat_201_totals,
	compute_vat_201,
	filing_deadline_status,
	reminder_lead_days,
	sum_customs_declarations,
)
from taxmate.uae_vat.utils.vat_audit import log_field_changes
from taxmate.uae_vat.utils.vat_group import active_group_for_company, member_windows, merge_vat_201_boxes


class UAEVAT201FilingLog(Document):
	def before_update_after_submit(self):
		filing.protect(self)

	def validate(self):
		if getdate(self.period_end) < getdate(self.period_start):
			frappe.throw(_("Period End cannot be before Period Start."))
		self.filing_due_date = filing.vat_deadline(self.period_end, self.company)
		self._assert_unique_period()
		self._assert_group_filing_rules()
		self._set_company_trn()
		filing.protect(self)
		if hasattr(self, "deadline_status"):
			self.deadline_status = filing_deadline_status(
				self.filing_due_date, self.docstatus, lead_days=reminder_lead_days()
			)
		log_field_changes(self, AUDIT_VAT201_FIELDS)

	def before_cancel(self):
		filing.check_correction(self)

	def before_submit(self):
		filing.confirm(self)
		self._assert_no_overlapping_filed_period()
		self.filed_on = now_datetime()
		self.filed_by = frappe.session.user
		self.deadline_status = "Filed"
		if hasattr(self, "status"):
			self.status = "Filed"

	# on_cancel: no extra handling needed -- Frappe moves docstatus to 2 and
	# child table rows (the boxes) cancel with the parent automatically.
	# filed_on / filed_by are deliberately left as-is, as history of what was
	# originally filed; only the amended copy (docstatus 0) gets edited further.

	@frappe.whitelist(methods=["POST"])
	def generate(self):
		"""(Re-)compute VAT 201 boxes from the ledger plus customs (or override) Box 6/7.

		Only usable while the log is a Draft. Once submitted, the document is
		locked by Frappe's own docstatus mechanism -- correct it via Cancel +
		Amend, not by trying to regenerate a filed return in place.
		"""
		self.check_permission("write")
		filing.check_filing_access(self)
		if self.docstatus != 0:
			frappe.throw(_("This filing is already submitted. Amend it instead of regenerating it in place."))

		result = self._refresh_boxes_from_ledger()
		filing.prepare(self)
		self.save()
		return result

	def on_submit(self):
		_close_filing_todos(self.name)

	def _refresh_boxes_from_ledger(self):
		self._set_company_trn(required=True)
		result = None
		if cint(self.get("include_group_members")) and self.vat_group:
			result = self._compute_group_return()
		else:
			if not self.get("boxes_6_7_manual"):
				customs = sum_customs_declarations(self.company, self.period_start, self.period_end)
				self.box_6_amount = customs["box_6_amount"]
				self.box_6_vat_amount = customs["box_6_vat_amount"]
				self.box_7_amount = customs["box_7_amount"]
				self.box_7_vat_amount = customs["box_7_vat_amount"]
			result = compute_vat_201(
				company=self.company,
				period_start=self.period_start,
				period_end=self.period_end,
				box_6_amount=self.box_6_amount or 0,
				box_6_vat_amount=self.box_6_vat_amount or 0,
				box_7_amount=self.box_7_amount or 0,
				box_7_vat_amount=self.box_7_vat_amount or 0,
			)
		self._apply_annual_adjustment(result)
		self._apply_compute_result(result)
		return result

	@frappe.whitelist(methods=["POST"])
	def export_accountant_pack(self):
		from taxmate.uae_vat.utils.vat_201_export import export_accountant_pack

		self.check_permission("write")
		filing.check_filing_access(self)
		if self.docstatus == 0:
			filing.verify(self)
		else:
			frappe.throw(_("Use the original archived pack for this historical filing."))
		return export_accountant_pack(self)

	def _assert_unique_period(self) -> None:
		existing = frappe.db.get_value(
			"UAE VAT 201 Filing Log",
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
				_("VAT 201 Filing Log {0} already covers this company and period.").format(existing),
				title=_("Duplicate VAT 201 Period"),
			)

	def _assert_no_overlapping_filed_period(self) -> None:
		overlap = frappe.db.sql(
			"""
			select name from `tabUAE VAT 201 Filing Log`
			where company = %s and docstatus = 1 and name != %s
				and period_start <= %s and period_end >= %s
			limit 1 for update
			""",
			(self.company, self.name or "", self.period_end, self.period_start),
		)
		if overlap:
			frappe.throw(
				_(
					"Submitted VAT 201 Filing Log {0} already covers overlapping dates. "
					"Cancel that filing before submitting another return for the same books."
				).format(overlap[0][0]),
				title=_("Overlapping VAT 201 Period"),
			)

	def _set_company_trn(self, required: bool = False) -> None:
		if cint(self.get("include_group_members")) and self.vat_group:
			frappe.has_permission("UAE VAT Group", "read", self.vat_group, throw=True)
			group_trn = frappe.db.get_value("UAE VAT Group", self.vat_group, "group_trn") or ""
			self.company_trn = group_trn
			if required and not group_trn:
				frappe.throw(
					_("Enter the group registration number on the submitted VAT Group."),
					title=_("VAT Group TIN Required"),
				)
			return
		trn = normalize_trn(frappe.db.get_value("Company", self.company, "tax_id"))
		self.company_trn = trn
		if required and not trn:
			frappe.throw(
				_(
					"Set Tax ID (TRN) on {0} before generating or filing VAT 201. "
					"Do not file another company's TRN against these books."
				).format(self.company),
				title=_("Company TRN Required"),
			)
		if required and trn:
			validate_trn(trn, _("Company Tax ID (TRN)"))

	def _assert_group_filing_rules(self) -> None:
		if not self.meta.has_field("vat_group"):
			return
		group = active_group_for_company(self.company, self.period_end)
		if frappe.db.exists("DocType", "UAE VAT Group Member"):
			members = frappe.qb.DocType("UAE VAT Group Member")
			groups = frappe.qb.DocType("UAE VAT Group")
			overlap = (
				frappe.qb.from_(members)
				.join(groups)
				.on(members.parent == groups.name)
				.select(groups.name)
				.where(
					(groups.docstatus == 1)
					& (members.company == self.company)
					& (members.from_date <= self.period_end)
					& (members.to_date.isnull() | (members.to_date >= self.period_start))
				)
				.run(pluck=True)
			)
			if overlap and (
				not group
				or set(overlap) != {group["name"]}
				or (self.vat_group and self.vat_group != group["name"])
			):
				frappe.throw(_("Split the filing at the VAT group membership change."))
		if self.vat_group and not group:
			frappe.throw(_("The selected VAT group is not active for this company and period."))
		if group and not self.vat_group:
			self.vat_group = group["name"]
		if group and group["is_representative"] and not cint(self.get("include_group_members")):
			frappe.throw(
				_(
					"{0} is the representative of VAT group {1}. Tick Include Group Members "
					"and file one return for the group — members must not file separately."
				).format(self.company, group["name"])
			)
		if group and not group["is_representative"] and not cint(self.get("include_group_members")):
			frappe.throw(
				_(
					"{0} is a member of VAT group {1}. File VAT 201 on representative {2} "
					"with Include Group Members ticked."
				).format(self.company, group["name"], group["representative_company"])
			)
		if cint(self.get("include_group_members")):
			if not self.vat_group:
				frappe.throw(_("Set VAT Group before including members."))
			rep = frappe.db.get_value("UAE VAT Group", self.vat_group, "representative_company")
			if rep != self.company:
				frappe.throw(_("Only the representative company {0} can file a group VAT 201.").format(rep))
			if frappe.db.get_value("UAE VAT Group", self.vat_group, "docstatus") != 1:
				frappe.throw(_("Submit the VAT Group election before filing a group return."))

	def _compute_group_return(self) -> dict:
		from taxmate.uae_e_invoicing.constants import AED_CURRENCY
		from taxmate.uae_vat.utils.vat_group import internal_vouchers

		frappe.has_permission("UAE VAT Group", "read", self.vat_group, throw=True)
		if not (self.elimination_reference or "").strip():
			frappe.throw(
				_("Reconcile internal supplies and enter the group elimination workpaper reference.")
			)
		validate_trn(self.company_trn, _("VAT group TRN"))
		companies = member_windows(self.vat_group, self.period_start, self.period_end)
		if len(companies) < 2:
			frappe.throw(_("At least two VAT group members must overlap this period."))
		if (self.company, getdate(self.period_start), getdate(self.period_end)) not in companies:
			frappe.throw(
				_("Representative {0} must belong to {1} throughout the filing period.").format(
					self.company, self.vat_group
				)
			)
		results = []
		box_6 = box_6_vat = box_7 = box_7_vat = 0.0
		for company, start, end in companies:
			frappe.has_permission("Company", "read", company, throw=True)
			if frappe.db.exists(
				"UAE VAT 201 Filing Log",
				{
					"company": company,
					"docstatus": 1,
					"period_start": ["<=", end],
					"period_end": [">=", start],
				},
			):
				frappe.throw(_("A member already has a filed return in this period."))
			internal = internal_vouchers(company, start, end, companies)
			customs = sum_customs_declarations(company, start, end)
			box_6 += customs["box_6_amount"]
			box_6_vat += customs["box_6_vat_amount"]
			box_7 += customs["box_7_amount"]
			box_7_vat += customs["box_7_vat_amount"]
			if self.get("boxes_6_7_manual"):
				results.append(compute_vat_201(company, start, end, 0, 0, 0, 0, internal=internal))
			else:
				results.append(
					compute_vat_201(
						company,
						start,
						end,
						customs["box_6_amount"],
						customs["box_6_vat_amount"],
						customs["box_7_amount"],
						customs["box_7_vat_amount"],
						internal=internal,
					)
				)
		if not self.get("boxes_6_7_manual"):
			self.box_6_amount = box_6
			self.box_6_vat_amount = box_6_vat
			self.box_7_amount = box_7
			self.box_7_vat_amount = box_7_vat
		detail = merge_vat_201_boxes(results)
		if self.get("boxes_6_7_manual"):
			detail = [row for row in detail if row["box_no"] not in {"6", "7"}]
			detail.append(
				{
					"box_no": "6",
					"legend": _("Goods imported into the UAE"),
					"amount": self.box_6_amount or 0,
					"vat_amount": self.box_6_vat_amount or 0,
					"is_subtotal": 0,
				}
			)
			detail.append(
				{
					"box_no": "7",
					"legend": _("Adjustments to goods imported into the UAE"),
					"amount": self.box_7_amount or 0,
					"vat_amount": self.box_7_vat_amount or 0,
					"is_subtotal": 0,
				}
			)
		boxes, totals = append_vat_201_totals(detail)
		return {
			"boxes": boxes,
			**totals,
			"tax_currency": AED_CURRENCY,
			"tax_currency_rate": 1.0,
		}

	def _apply_annual_adjustment(self, result):
		from frappe.utils import flt

		from taxmate.uae_vat.utils.apportionment import annual_adjustment

		self.annual_adjustment = 0
		if not self.annual_method or self.annual_method == "Not due":
			return
		if (
			not self.annual_end
			or getdate(add_days(self.annual_end, 1)) != getdate(self.period_start)
			or not (self.input_review or "").strip()
		):
			frappe.throw(_("Check the VAT year end, first subsequent return and reconciliation reference."))
		if self.annual_method == "Specialist schedule":
			self.annual_adjustment = flt(self.annual_special, 2)
		else:
			if not self.input_confirmed:
				frappe.throw(_("Confirm the annual input VAT reconciliation, including actual use."))
			try:
				self.annual_adjustment = annual_adjustment(
					self.annual_eligible,
					self.annual_ineligible,
					self.annual_residual,
					self.annual_claimed,
					self.annual_actual,
				)
			except ValueError:
				frappe.throw(_("Review the annual residual VAT schedule."))
		if not self.annual_adjustment:
			return
		detail = [row.copy() for row in result["boxes"] if row["box_no"] not in {"8", "11", "12", "13", "14"}]
		for row in detail:
			if row["box_no"] == "9":
				row["vat_amount"] = flt(row["vat_amount"] + self.annual_adjustment, 2)
		boxes, totals = append_vat_201_totals(detail)
		by_no = {row["box_no"]: row for row in boxes}
		result["boxes"] = [by_no[row["box_no"]] for row in result["boxes"]]
		result.update(totals)

	def _apply_compute_result(self, result: dict) -> None:
		self.set("boxes", [])
		for row in result["boxes"]:
			self.append(
				"boxes",
				{
					"box_no": row["box_no"],
					"legend": row["legend"],
					"amount": row["amount"],
					"vat_amount": row["vat_amount"],
					"is_subtotal": row.get("is_subtotal"),
				},
			)
		self.net_vat_due = result["net_vat_due"]
		if self.meta.has_field("tax_currency"):
			self.tax_currency = result.get("tax_currency") or "AED"
			self.tax_currency_rate = result.get("tax_currency_rate") or 1
		self.generated_on = now_datetime()


def _close_filing_todos(name: str) -> None:
	for todo in frappe.get_all(
		"ToDo",
		filters={"reference_type": "UAE VAT 201 Filing Log", "reference_name": name, "status": "Open"},
		pluck="name",
	):
		frappe.db.set_value("ToDo", todo, "status", "Closed")


@frappe.whitelist(methods=["POST"])
def get_or_create(company: str, period_start: str, period_end: str) -> str:
	"""Return the name of the filing log for this company/period, creating a Draft if needed."""
	if not frappe.has_permission("UAE VAT 201 Filing Log", "create"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	if not frappe.has_permission("Company", "read", company):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	existing = frappe.db.get_value(
		"UAE VAT 201 Filing Log",
		{"company": company, "period_start": period_start, "period_end": period_end, "docstatus": ["!=", 2]},
		"name",
	)
	if existing:
		frappe.get_doc("UAE VAT 201 Filing Log", existing).check_permission("read")
		return existing

	doc = frappe.get_doc(
		{
			"doctype": "UAE VAT 201 Filing Log",
			"company": company,
			"period_start": period_start,
			"period_end": period_end,
		}
	)
	doc.insert()
	return doc.name


@frappe.whitelist(methods=["POST"])
def generate_filing(name: str):
	"""Recompute boxes on a Draft VAT 201. Catalog action generate_vat_201."""
	if not name:
		frappe.throw(_("Filing name is required."))
	doc = frappe.get_doc("UAE VAT 201 Filing Log", name)
	return doc.generate()
