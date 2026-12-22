# Copyright (c) 2026, Sourav Singh and contributors
# For license information, please see license.txt

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, getdate, today

from taxmate.uae_compliance.utils.authorities import resolve_authority_deadlines
from taxmate.uae_compliance.utils.deadlines import (
	ubo_change_reporting_deadline,
	ubo_change_status,
	ubo_register_status,
)
from taxmate.uae_compliance.utils.ownership import chain_resolves_to_natural_person, nominee_named


def get_compliance_settings():
	return frappe.get_single("UAE Compliance Settings")


class UAEUBORegister(Document):
	def validate(self):
		if self.last_reviewed_on and getdate(self.last_reviewed_on) > getdate(today()):
			frappe.throw(_("The review date cannot be in the future."))
		self._validate_owner_rows()
		self._recompute_change_log()
		self.status = ubo_register_status([row.status for row in self.change_log])

	def _validate_owner_rows(self):
		from frappe.utils import flt

		active = [row for row in self.beneficial_owners if row.is_active]
		for row in active:
			basis = row.control_basis or ""
			if not 0 <= flt(row.ownership_percentage) <= 100 or not 0 <= flt(row.voting_percentage) <= 100:
				frappe.throw(_("Beneficial ownership and voting rights must be percentages."))
			if basis.startswith("Ownership") and flt(row.ownership_percentage) < 25:
				frappe.throw(_("Ownership basis requires at least 25% direct or indirect ownership."))
			if basis.startswith("Holds") and flt(row.voting_percentage) < 25:
				frappe.throw(_("Voting control requires at least 25% of votes."))
			if basis.startswith("Senior") and any(
				not (r.control_basis or "").startswith("Senior") for r in active
			):
				frappe.throw(
					_("Senior management is a fallback only when no controlling person is identified.")
				)
			if not basis.startswith(("Holds", "Ownership")) and not (row.control_reference or "").strip():
				frappe.throw(_("Record the evidence for control or senior management fallback."))
		old = self.get_doc_before_save()

		if old:
			if {r.name for r in old.beneficial_owners} - {r.name for r in self.beneficial_owners}:
				frappe.throw(_("Keep the owner in the register and enter the date their control ended."))
			if {r.name for r in old.change_log} - {r.name for r in self.change_log}:
				frappe.throw(_("Keep the existing ownership change history."))

		def ownership(rows):
			return {r.name: tuple(str(r.get(field.fieldname) or "") for field in r.meta.fields) for r in rows}

		if (
			old
			and ownership(self.beneficial_owners) != ownership(old.beneficial_owners)
			and not any(not r.name or r.is_new() for r in self.change_log)
		):
			frappe.throw(_("Log a dated ownership change with the updated register."))
		for row in self.beneficial_owners:
			if (
				row.became_ubo_on
				and row.ceased_to_be_ubo_on
				and getdate(row.ceased_to_be_ubo_on) < getdate(row.became_ubo_on)
			):
				frappe.throw(_("Row #{0}: Control cannot end before it starts.").format(row.idx))
			if not chain_resolves_to_natural_person(
				row.get("person_type"), row.get("ultimate_natural_person")
			):
				frappe.throw(
					_(
						"Row #{0}: {1} is a legal entity — name the natural person the control chain resolves to."
					).format(row.idx, row.full_name)
				)
			if not nominee_named(cint(row.get("is_nominee")), row.get("nominee_for")):
				frappe.throw(_("Row #{0}: name who {1} is a nominee for.").format(row.idx, row.full_name))
			if not row.is_active and not row.ceased_to_be_ubo_on:
				frappe.throw(
					_(
						"Row #{0}: set 'Ceased to be UBO On' for {1}, who is marked as no longer an active UBO."
					).format(row.idx, row.full_name)
				)
			if row.is_active and row.ceased_to_be_ubo_on:
				frappe.throw(
					_("Row #{0}: {1} has a 'Ceased to be UBO On' date but is still marked active.").format(
						row.idx, row.full_name
					)
				)

	def _recompute_change_log(self):
		settings = get_compliance_settings()
		rules = [
			{
				"authority": row.authority,
				"ubo_change_report_deadline_days": row.ubo_change_report_deadline_days,
			}
			for row in (settings.get("licence_authorities") or [])
		]
		windows = resolve_authority_deadlines(
			self.get("licence_authority"),
			rules,
			{"ubo_change_report_deadline_days": settings.ubo_change_report_deadline_days or 15},
		)
		deadline_days = windows["ubo_change_report_deadline_days"]
		current_date = getdate(today())

		for row in self.change_log:
			if not row.change_date or getdate(row.change_date) > current_date:
				frappe.throw(_("Row #{0}: Enter a change date on or before today.").format(row.idx))
			change_date = getdate(row.change_date)
			reported_on = getdate(row.reported_to_authority_on) if row.reported_to_authority_on else None
			if reported_on and not change_date <= reported_on <= current_date:
				frappe.throw(
					_("Row #{0}: The reporting date must fall between the change and today.").format(row.idx)
				)
			row.reporting_deadline = ubo_change_reporting_deadline(change_date, deadline_days)
			row.status = ubo_change_status(change_date, reported_on, deadline_days, current_date)

	@frappe.whitelist(methods=["POST"])
	def log_change(self, change_type: str, change_date: str, description: str = ""):
		"""Append a change-log row (called from the form's 'Log a Change' button)."""
		self.check_permission("write")
		self.append(
			"change_log",
			{
				"change_type": change_type,
				"change_date": change_date,
				"description": description,
			},
		)
		self.save()
		return self.name
