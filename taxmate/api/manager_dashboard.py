"""Operational approval inbox for a single-company manager."""

import frappe
from frappe import _
from frappe.model.workflow import (
	apply_workflow,
	get_transitions,
	get_workflow,
	get_workflow_name,
	has_approval_access,
)
from frappe.utils import cint

from taxmate.api.draft_review import HELD, guard_submission, review_states
from taxmate.api.resource import assert_allowed_doctype, assert_company_read, require_login
from taxmate.billing.entitlement import require_company_entitlement
from taxmate.setup.manager import OPERATIONS
from taxmate.setup.spa_roles import spa_roles_of
from taxmate.utils.company import get_default_company, user_companies


def _require_manager(company: str) -> None:
	require_login()
	if (
		not company
		or spa_roles_of() != ["manager"]
		or user_companies() != [company]
		or get_default_company() != company
	):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	assert_company_read(company)
	require_company_entitlement(company)


def _actions(doc, workflow) -> list[str]:
	if not workflow:
		return ["Submit"]
	if not doc.get(workflow.workflow_state_field):
		return []
	submitted = {s.state for s in workflow.states if cint(s.doc_status) == 1}
	return [
		t.action
		for t in get_transitions(doc, workflow)
		if t.next_state in submitted and has_approval_access(frappe.session.user, doc, t)
	]


@frappe.whitelist(methods=["GET"])
def pending(company: str) -> list[dict]:
	_require_manager(company)
	result = []
	for dt in sorted(OPERATIONS):
		assert_allowed_doctype(dt)
		if not frappe.has_permission(dt, "read") or not frappe.has_permission(dt, "submit"):
			continue
		workflow = get_workflow(dt) if get_workflow_name(dt) else None
		meta = frappe.get_meta(dt)
		fields = ["name", "creation", "modified"]
		fields.extend(
			f
			for f in (
				"customer_name",
				"supplier_name",
				"party_name",
				"stock_entry_type",
				"purpose",
				"material_request_type",
				"grand_total",
				"currency",
				"total_incoming_value",
				"total_outgoing_value",
				"schedule_date",
				"delivery_date",
				"valid_till",
			)
			if meta.has_field(f)
		)
		start = 0
		while True:
			rows = frappe.get_list(
				dt,
				filters={"company": company, "docstatus": 0},
				fields=fields,
				order_by="creation asc, name asc",
				limit_start=start,
				limit_page_length=100,
			)
			reviews = review_states(company, dt, rows)
			for row in rows:
				review = reviews.get((row.name, row.creation))
				if review and review.decision in HELD:
					continue
				if review:
					row.previous_remarks = review.remarks
				actions = ["Submit"]
				if workflow:
					doc = frappe.get_doc(dt, row.name)
					if not doc.has_permission("submit"):
						continue
					actions = _actions(doc, workflow)
				if actions:
					result.append(dict(row, doctype=dt, actions=actions))
			if len(rows) < 100:
				break
			start += len(rows)
	return sorted(result, key=lambda d: (d["creation"], d["name"]))


@frappe.whitelist(methods=["POST"])
def approve(company: str, doctype: str, name: str, modified: str, action: str) -> dict:
	_require_manager(company)
	if doctype not in OPERATIONS or not name:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	assert_allowed_doctype(doctype)
	if not frappe.get_list(doctype, filters={"name": name, "company": company}, pluck="name", limit=1):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	doc = frappe.get_doc(doctype, name, for_update=True)
	doc.check_permission("read")
	doc.check_permission("submit")
	if doc.company != company:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if doc.docstatus != 0 or str(doc.modified) != modified:
		frappe.throw(_("This draft changed. Refresh the queue and review it again."))
	workflow = get_workflow(doctype) if get_workflow_name(doctype) else None
	guard_submission(doc)
	if action not in _actions(doc, workflow):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if workflow:
		apply_workflow(doc.as_dict(), action)
	else:
		doc.submit()
	return {"name": name, "docstatus": frappe.db.get_value(doctype, name, "docstatus")}
