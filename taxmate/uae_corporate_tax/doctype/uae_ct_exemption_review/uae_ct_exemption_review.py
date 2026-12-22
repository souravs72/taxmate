"""Record independently checked external declarations for approved exempt persons."""

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import getdate, today

from taxmate.uae import filing
from taxmate.uae_corporate_tax.utils.eligibility import nine_months_after, valid_ct_number
from taxmate.uae_corporate_tax.utils.entity_rules import EXEMPT, REIT, exemption_checks
from taxmate.uae_corporate_tax.utils.tax_group import conflict


class UAECTExemptionReview(Document):
	def validate(self):
		filing.check_filing_access(self)
		if not self.period_start or not self.period_end:
			frappe.throw(_("Enter the financial year start and end dates."))
		start, end = getdate(self.period_start), getdate(self.period_end)
		if start < getdate("2023-06-01") or end < start:
			frappe.throw(_("Check the exemption period."))
		self.due_date = nine_months_after(end)
		self.reviewed_by = None
		self.company_trn = None
		self.status = "Evidence required"
		if self.ongoing:
			self.check_eligibility()
			self.status = "Awaiting confirmation"

	def check_eligibility(self):
		start, end = getdate(self.period_start), getdate(self.period_end)
		if not frappe.db.exists("UAE CT Settings", self.company):
			frappe.throw(_("Set up the exempt company in UAE CT Settings first."))
		settings = frappe.get_doc("UAE CT Settings", self.company)
		settings.check_permission("read")
		if (
			settings.ct_scope != EXEMPT
			or not valid_ct_number(
				settings.ct_trn or "", frappe.db.get_value("Company", self.company, "tax_id")
			)
			or not settings.ct_certificate
			or not settings.ct_effective_from
			or getdate(settings.ct_effective_from) > start
			or (settings.ct_effective_until and getdate(settings.ct_effective_until) < end)
		):
			frappe.throw(
				_("Verify exempt status and the registration covering the entire declaration period.")
			)
		self.company_trn = settings.ct_trn
		listing = getdate(self.listing_date) if self.listing_date else None
		if self.category == REIT and listing and listing > end:
			frappe.throw(_("The listing cannot be after the relevant financial year."))
		try:
			exemption_checks(self.as_dict(), start, listing)
		except ValueError as exc:
			frappe.throw(str(exc))

	def before_submit(self):
		old = self.get_doc_before_save()
		if not old or old.modified_by == frappe.session.user or old.owner == frappe.session.user:
			frappe.throw(_("A second authorized user must confirm the saved declaration."))
		if any(
			str(old.get(f.fieldname) or "") != str(self.get(f.fieldname) or "")
			for f in self.meta.fields
			if f.fieldtype != "Section Break"
		):
			frappe.throw(_("Save the revised declaration before independent confirmation."))
		self.check_eligibility()
		if (
			not self.ongoing
			or not (self.authority_reference or "").strip()
			or not self.authority_date
			or not getdate(self.period_end) <= getdate(self.authority_date) <= getdate(today())
		):
			frappe.throw(_("Record the actual declaration date and EmaraTax acknowledgement."))
		if not self.authority_receipt or not frappe.db.exists(
			"File",
			dict(
				file_url=self.authority_receipt,
				is_private=1,
				attached_to_doctype=self.doctype,
				attached_to_name=self.name,
			),
		):
			frappe.throw(_("Attach a private receipt to this declaration."))
		frappe.db.get_value("Company", self.company, "name", for_update=True)
		self.authority_reference = self.authority_reference.strip()
		if conflict(self.company, self.period_start, self.period_end):
			frappe.throw(_("A return or declaration already covers these dates."))
		if frappe.db.get_value(
			self.doctype,
			dict(company=self.company, docstatus=1, authority_reference=self.authority_reference),
			"name",
			for_update=True,
		):
			frappe.throw(_("This declaration acknowledgement is already recorded."))
		self.status = "Declaration recorded"
		self.reviewed_by = frappe.session.user


@frappe.whitelist(methods=["POST"])
def confirm(name: str, modified: str) -> str:
	doc = frappe.get_doc("UAE CT Exemption Review", name, for_update=True)
	doc.check_permission("submit")
	filing.check_action_company(doc)
	if doc.docstatus or str(doc.modified) != modified:
		frappe.throw(_("Reload the latest declaration before confirming."))
	doc.submit()
	return doc.name
