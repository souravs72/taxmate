"""Attachments of a document, for the SPA form sidebar (Desk's "Attachments").

Callers: frontend components/Attachments.tsx via METHOD.attachments,
METHOD.attachmentsUpload, and METHOD.attachmentsRemove. All three are on
taxmate.api.get_catalog().
"""

from __future__ import annotations

from typing import Any

import frappe
from frappe import _
from frappe.utils.file_manager import save_file

from taxmate.api.resource import assert_allowed_doctype, require_login
from taxmate.billing.entitlement import require_company_entitlement

# Desk lists every attachment; keep a ceiling so one document cannot flood the page.
_LIMIT = 100


def _bound(doctype: str, name: str, ptype: str) -> None:
	"""The document exists, is on the catalog, and the caller may ``ptype`` it.

	One answer for a bad type, a missing name, and a forbidden name, so other
	tenants' records are not confirmed. A list or dict in place of a string is
	rejected here: Frappe would otherwise read it as a filter.
	"""
	require_login()
	if not isinstance(doctype, str) or not isinstance(name, str) or not doctype or not name:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	assert_allowed_doctype(doctype)
	if doctype.startswith("UAE "):
		require_company_entitlement()
	if doctype == "UAE E-Invoice Log" and ptype != "read":
		frappe.throw(_("Provider evidence is read-only."), frappe.PermissionError)
	if not frappe.db.exists(doctype, name) or not frappe.has_permission(doctype, ptype, doc=name):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	from taxmate.api.resource import _refuse_outside_active_company

	_refuse_outside_active_company(doctype, name)


@frappe.whitelist(methods=["GET"])
def get(doctype: str, name: str) -> dict[str, Any]:
	"""Files attached to doctype/name, newest first, with what the user may do.

	Desk hides the form sidebar (and its attachments) when the DocType sets
	hide_toolbar, and stops adding at max_attachments; ``hidden`` and
	``can_attach`` follow both.
	"""
	_bound(doctype, name, "read")
	meta = frappe.get_meta(doctype)
	if meta.hide_toolbar:
		return {"files": [], "can_attach": False, "can_remove": False, "hidden": True}
	files = frappe.get_all(
		"File",
		filters={"attached_to_doctype": doctype, "attached_to_name": name, "is_folder": 0},
		fields=[
			"name",
			"file_name",
			"file_url",
			"is_private",
			"file_size",
			"creation",
			"owner",
			"attached_to_field",
		],
		order_by="creation desc",
		limit=_LIMIT,
	)
	if doctype in ("UAE CT Filing Log", "UAE VAT 201 Filing Log"):
		from taxmate.uae.filing import is_accountant_pack

		for file in files:
			file.accountant_pack = is_accountant_pack(file)
	for file in files:
		file.pop("attached_to_field", None)
	# A flag for the add/remove buttons. upload and remove check write again.
	can_write = False
	if doctype != "UAE E-Invoice Log" and frappe.has_permission(doctype, "write", doc=name):
		can_write = True
	total = frappe.db.count(
		"File", {"attached_to_doctype": doctype, "attached_to_name": name, "is_folder": 0}
	)
	full = bool(meta.max_attachments) and total >= meta.max_attachments
	return {
		"files": files,
		"can_attach": can_write and not full,
		"can_remove": can_write,
		"hidden": False,
	}


@frappe.whitelist(methods=["POST"])
def upload(doctype: str, name: str) -> dict[str, Any]:
	"""Store one private file on doctype/name. The bytes come from the multipart body."""
	_bound(doctype, name, "write")
	meta = frappe.get_meta(doctype)
	if meta.hide_toolbar:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if meta.max_attachments:
		total = frappe.db.count(
			"File", {"attached_to_doctype": doctype, "attached_to_name": name, "is_folder": 0}
		)
		if total >= meta.max_attachments:
			frappe.throw(_("Maximum number of attachments reached"), frappe.ValidationError)
	request = getattr(frappe.local, "request", None)
	files = getattr(request, "files", None) if request else None
	uploaded = files.get("file") if files else None
	if not uploaded:
		frappe.throw(_("No file uploaded"), frappe.ValidationError)
	content = uploaded.stream.read()
	if not content:
		frappe.throw(_("No file uploaded"), frappe.ValidationError)
	filename = frappe.utils.cstr(uploaded.filename or "attachment")
	if doctype.startswith("UAE "):
		from taxmate.uae.evidence import save_file as save_evidence

		saved = save_evidence(filename, content, doctype, name, is_private=1)
	else:
		saved = save_file(filename, content, doctype, name, is_private=1)
	return {"name": saved.name, "file_name": saved.file_name, "file_url": saved.file_url}


@frappe.whitelist(methods=["POST"])
def remove(doctype: str, name: str, file: str) -> dict[str, Any]:
	"""Delete a file only when it is attached to this document.

	Desk's remove_attach deletes by file id alone. A caller who can write one
	document must not be able to delete a file on another.
	"""
	_bound(doctype, name, "write")
	if not isinstance(file, str) or not file:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if frappe.get_meta(doctype).hide_toolbar:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	row = frappe.db.get_value("File", file, ["attached_to_doctype", "attached_to_name"], as_dict=True)
	if not row or row.attached_to_doctype != doctype or row.attached_to_name != name:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	frappe.delete_doc("File", file)
	return {"ok": True}
