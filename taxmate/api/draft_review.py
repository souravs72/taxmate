"""Correction requests follow the draft, independently of ERPNext posting status."""

import hashlib
import json

import frappe
from frappe import _
from frappe.utils import get_datetime

from taxmate.api.resource import assert_allowed_doctype, assert_company_read, require_login
from taxmate.billing.entitlement import require_company_entitlement
from taxmate.setup.manager import OPERATIONS
from taxmate.setup.spa_roles import spa_roles_of
from taxmate.utils.company import get_default_company

LOG = "TaxMate Draft Review"
HELD = ("Returned", "Rejected")


def _identity(doc):
	return dict(
		company=doc.company, document_type=doc.doctype, document_name=doc.name, draft_created=doc.creation
	)


def _last(doc, *, lock=False):
	return frappe.db.get_value(
		LOG,
		_identity(doc),
		["name", "owner", "decision", "remarks", "draft_modified", "revision_digest", "creation"],
		as_dict=True,
		order_by="creation desc",
		for_update=lock,
	)


def review_states(company, doctype, rows):
	"""One indexed lookup per page of already permission-filtered names."""
	if not rows:
		return {}
	events = frappe.get_all(
		LOG,
		filters={
			"company": company,
			"document_type": doctype,
			"document_name": ["in", [r.name for r in rows]],
		},
		fields=["document_name", "draft_created", "decision", "remarks"],
		order_by="creation desc",
		limit=0,
	)
	states = {}
	for event in events:
		states.setdefault((event.document_name, event.draft_created), event)
	return states


def _digest(doc):
	"""Compare business fields and ordered child rows, ignoring save metadata and generated row IDs."""

	def content(value):
		if isinstance(value, dict):
			return {
				key: content(v)
				for key, v in value.items()
				if not key.startswith("_")
				and key
				not in {
					"name",
					"modified",
					"modified_by",
					"creation",
					"owner",
					"idx",
					"parent",
					"parenttype",
					"parentfield",
				}
			}
		if isinstance(value, list):
			return [content(v) for v in value]
		return value

	values = content(doc.as_dict())
	# ERPNext refreshes automatic posting time even on an unchanged stock draft.
	if not values.get("set_posting_time"):
		values.pop("posting_time", None)
	data = json.dumps(values, default=str, sort_keys=True)
	return hashlib.sha256(data.encode()).hexdigest()


def _record(doc, decision, remarks=""):
	# The private log grants no client DocPerms. Actor checks run before this insert.
	frappe.get_doc(
		doctype=LOG,
		**_identity(doc),
		draft_modified=doc.modified,
		revision_digest=_digest(doc),
		decision=decision,
		remarks=remarks,
	).insert(ignore_permissions=True)


def _notify(doc, recipient, subject):
	frappe.get_doc(
		doctype="Notification Log",
		type="Alert",
		for_user=recipient,
		from_user=frappe.session.user,
		document_type=doc.doctype,
		document_name=doc.name,
		subject=subject,
	).insert(ignore_permissions=True)


def guard_submission(doc, method=None):
	"""Enforce the same decision for Desk, workflows and direct submission."""
	if doc.doctype not in OPERATIONS or not doc.creation:
		return
	last = _last(doc, lock=True)
	if last and last.decision in HELD:
		frappe.throw(
			_("The creator must correct this draft and resubmit it for review."), frappe.PermissionError
		)


def _draft(company, doctype, name, *, lock=False):
	require_login()
	if not company or get_default_company() != company or doctype not in OPERATIONS or not name:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	assert_company_read(company)
	require_company_entitlement(company)
	assert_allowed_doctype(doctype)
	if not frappe.get_list(doctype, filters={"company": company, "name": name}, pluck="name", limit=1):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	doc = frappe.get_doc(doctype, name, for_update=lock)
	doc.check_permission("read")
	if doc.company != company:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return doc


def _check_version(doc, modified):
	if doc.docstatus != 0 or not modified or get_datetime(modified) != get_datetime(doc.modified):
		frappe.throw(_("This draft changed. Refresh and review it again."))


def _corrected(doc, last):
	return (
		doc.modified_by == doc.owner
		and get_datetime(doc.modified) > get_datetime(last.draft_modified)
		and _digest(doc) != last.revision_digest
	)


@frappe.whitelist(methods=["POST"])
def decide(company: str, doctype: str, name: str, modified: str, decision: str, remarks: str) -> dict:
	from frappe.model.workflow import get_workflow, get_workflow_name

	from taxmate.api.manager_dashboard import _actions, _require_manager

	_require_manager(company)
	remarks = (remarks or "").strip()
	if decision not in HELD or not remarks or len(remarks) > 1000:
		frappe.throw(_("Choose a decision and enter a reason of up to 1,000 characters."))
	doc = _draft(company, doctype, name, lock=True)
	_check_version(doc, modified)
	doc.check_permission("submit")
	guard_submission(doc)
	workflow = get_workflow(doctype) if get_workflow_name(doctype) else None
	if not _actions(doc, workflow):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if not frappe.db.get_value("User", doc.owner, "enabled") or not frappe.has_permission(
		doctype, "write", doc=doc, user=doc.owner
	):
		frappe.throw(_("The creator can no longer correct this draft. Contact the company owner."))
	_record(doc, decision, remarks)
	message = (
		_("Corrections requested for {0}") if decision == "Returned" else _("Rejected for revision: {0}")
	)
	_notify(doc, doc.owner, message.format(frappe.utils.escape_html(doc.name)))
	return {"decision": decision}


@frappe.whitelist(methods=["GET"])
def status(company: str, doctype: str, name: str) -> dict:
	doc = _draft(company, doctype, name)
	if doc.docstatus != 0:
		return {}
	last = _last(doc)
	if not last:
		return {}
	result = {"decision": last.decision, "modified": str(doc.modified), "review": last.name}
	if doc.owner == frappe.session.user or spa_roles_of() == ["manager"]:
		result["remarks"] = last.remarks
		result["reviewer"] = last.owner
		result["creator"] = doc.owner == frappe.session.user
		result["corrected"] = _corrected(doc, last)
	return result


@frappe.whitelist(methods=["POST"])
def resubmit(company: str, doctype: str, name: str, modified: str, review: str) -> dict:
	doc = _draft(company, doctype, name, lock=True)
	_check_version(doc, modified)
	if doc.owner != frappe.session.user:
		frappe.throw(_("Only the creator can resubmit this draft."), frappe.PermissionError)
	doc.check_permission("write")
	last = _last(doc, lock=True)
	if not last or last.name != review or last.decision not in HELD:
		frappe.throw(_("This review is no longer current. Refresh the document."))
	if not _corrected(doc, last):
		frappe.throw(_("Save your corrections before resubmitting."))
	_record(doc, "Resubmitted", last.remarks)
	if (
		spa_roles_of(last.owner) == ["manager"]
		and frappe.db.get_value("User", last.owner, "enabled")
		and frappe.has_permission(doctype, "submit", doc=doc, user=last.owner)
	):
		_notify(doc, last.owner, _("Resubmitted for approval: {0}").format(frappe.utils.escape_html(name)))
	return {"decision": "Resubmitted"}
