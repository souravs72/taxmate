"""Full-period CT groups. The signed adjustment schedule is supplied by the tax preparer."""

import hashlib
import json

import frappe
from frappe import _
from frappe.utils import getdate

from taxmate.billing.entitlement import require_company_entitlement
from taxmate.uae.permissions import check_member_settings_read
from taxmate.uae.validation import normalize_trn
from taxmate.uae_corporate_tax.utils.eligibility import valid_ct_number
from taxmate.uae_corporate_tax.utils.entity_rules import MEMBER, PARENT, aggregate, ownership

SETTINGS = "UAE CT Settings"


def validate_settings(doc):
	if doc.ct_scope != PARENT and frappe.db.exists(
		SETTINGS, {"ct_scope": MEMBER, "group_parent": doc.company}
	):
		frappe.throw(_("Review linked subsidiaries before changing the approved parent classification."))
	if doc.ct_scope not in (PARENT, MEMBER):
		return
	frappe.has_permission("Company", "read", doc.company, throw=True)
	doc.group_trn = normalize_trn(doc.group_trn)
	if (
		not valid_ct_number(doc.group_trn or "", normalize_trn(doc.ct_trn))
		or not valid_ct_number(
			normalize_trn(doc.ct_trn) or "",
			normalize_trn(frappe.db.get_value("Company", doc.company, "tax_id")),
		)
		or not (doc.group_reference or "").strip()
		or not doc.group_start
		or (doc.group_end and getdate(doc.group_end) < getdate(doc.group_start))
		or not doc.group_eligible
		or not doc.group_standard
		or doc.elect_qfzp
		or doc.elect_small_business_relief
	):
		frappe.throw(
			_(
				"Complete the group approval, distinct registrations, dates and common accounting basis. Clear individual elections."
			)
		)
	if doc.ct_scope == MEMBER:
		if not doc.group_parent or doc.group_parent == doc.company:
			frappe.throw(_("Select a different parent company."))
		frappe.has_permission("Company", "read", doc.group_parent, throw=True)
		if not frappe.db.exists(
			SETTINGS,
			{
				"company": doc.group_parent,
				"ct_scope": PARENT,
				"group_trn": doc.group_trn,
				"group_standard": doc.group_standard,
			},
		):
			frappe.throw(
				_(
					"Register the parent first and match the approved group registration and accounting standard."
				)
			)
		try:
			ownership(doc.as_dict())
		except ValueError as exc:
			frappe.throw(str(exc))
	elif frappe.db.exists(
		SETTINGS, {"ct_scope": PARENT, "company": ["!=", doc.company], "group_trn": doc.group_trn}
	):
		frappe.throw(_("The group registration already has a parent."))


def conflict(company, start, end, *, include_declarations=True, locking=True):
	if include_declarations and frappe.db.get_value(
		"UAE CT Exemption Review",
		{"company": company, "docstatus": 1, "period_start": ["<=", end], "period_end": [">=", start]},
		"name",
		for_update=locking,
	):
		return True
	if frappe.db.get_value(
		"UAE CT Filing Log",
		{"company": company, "docstatus": 1, "period_start": ["<=", end], "period_end": [">=", start]},
		"name",
		for_update=locking,
	):
		return True
	m = frappe.qb.DocType("UAE CT Member Snapshot")
	f = frappe.qb.DocType("UAE CT Filing Log")
	query = (
		frappe.qb.from_(m)
		.join(f)
		.on(m.parent == f.name)
		.select(f.name)
		.where((m.entity == company) & (f.docstatus == 1) & (f.period_start <= end) & (f.period_end >= start))
		.limit(1)
	)
	if locking:
		query = query.for_update()
	return bool(query.run())


def group_totals(company, start, end, review):
	from taxmate.uae_corporate_tax.utils.corporate_tax import fetch_gl_totals

	if (
		start < getdate("2025-01-01")
		or not review.get("group_test")
		or not review.get("group_confirmed")
		or not (review.get("group_audit") or "").strip()
	):
		frappe.throw(
			_(
				"For periods beginning in 2025 or later, complete the group reconciliation and audited statement reference."
			)
		)
	parent = frappe.get_doc(SETTINGS, company)
	parent.check_permission("read")
	if parent.ct_scope != PARENT:
		frappe.throw(_("Verify the registered parent."))
	members = frappe.get_all(
		SETTINGS,
		filters={"ct_scope": MEMBER, "group_parent": company, "group_start": ["<=", end]},
		or_filters=[["group_end", "is", "not set"], ["group_end", ">=", start]],
		pluck="company",
	)
	snapshot = []
	ledgers = []
	trns = {parent.group_trn}
	for entity in sorted([company, *members]):
		frappe.has_permission("Company", "read", entity, throw=True)
		require_company_entitlement(entity)
		doc = frappe.get_doc(SETTINGS, entity)
		if entity != company:
			check_member_settings_read(doc)
		validate_settings(doc)
		if (
			doc.group_trn != parent.group_trn
			or doc.group_standard != parent.group_standard
			or doc.ct_trn in trns
			or not doc.ct_certificate
			or doc.dmtt_scope
			or not doc.ct_effective_from
			or getdate(doc.ct_effective_from) > start
			or (doc.ct_effective_until and getdate(doc.ct_effective_until) < end)
			or getdate(doc.group_start) > start
			or (doc.group_end and getdate(doc.group_end) < end)
			or frappe.db.get_value("Company", entity, "default_currency") != "AED"
		):
			frappe.throw(
				_("Check group and member registrations, eligibility, currency and full-period coverage.")
			)
		trns.add(doc.ct_trn)
		if review.get("docstatus") == 1:
			frappe.db.get_value("Company", entity, "name", for_update=True)
		if conflict(entity, start, end, locking=review.get("docstatus") == 1):
			frappe.throw(_("A member already has a submitted return covering these dates."))
		ledger = fetch_gl_totals(entity, start, end)
		ledgers.append(ledger)
		data = json.dumps([entity, str(doc.modified), ledger], sort_keys=True)
		snapshot.append(dict(entity=entity, source_digest=hashlib.sha256(data.encode()).hexdigest()))
	try:
		return aggregate(ledgers, review), snapshot
	except ValueError as exc:
		frappe.throw(str(exc))
