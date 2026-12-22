"""Whitelist for the dashboard IDP panel.

Login is checked here. Which job may run, and whether the result is a
draft, is decided in taxmate.idp.desk.
"""

from __future__ import annotations

from typing import Any

import frappe

from taxmate.api.resource import require_login
from taxmate.idp.desk import (
	diffs_from_compare,
	diffs_from_update,
	draft_instructions,
	draft_only_error,
	file_read_error,
	finish_draft,
	header_updates,
	keep_known_fields,
	match_filters,
	matches_from_rows,
	plan_run,
	resolve_ocr_language,
	review_from_extract,
	search_arguments,
	submit_requested,
)
from taxmate.idp.desk import (
	get_surface as _get_surface,
)
from taxmate.utils.company import get_default_company

SURFACE_METHOD = "taxmate.api.idp_desk.get_surface"
UPLOAD_METHOD = "taxmate.api.idp_desk.upload"
RUN_METHOD = "taxmate.api.idp_desk.run"
SAVE_METHOD = "taxmate.api.idp_desk.save"
GET_SCAN_METHOD = "taxmate.api.idp_desk.get_scan"
CANCEL_SCAN_METHOD = "taxmate.api.idp_desk.cancel_scan"


@frappe.whitelist()
def get_surface() -> dict:
	require_login()
	return _get_surface()


@frappe.whitelist()
def upload() -> dict:
	"""Accept a Scan file; normalize camera MIME quirks before IDP validates.

	Callers: CaptureDesk postFile → METHOD.idpUpload (catalog). Soft-fails with
	error_key instead of opaque 417 when MIME/size is wrong.
	User: foolproof Scan so upload does not show a generic read failure.
	"""
	require_login()
	from io import BytesIO

	from werkzeug.datastructures import FileStorage, ImmutableMultiDict

	from taxmate.idp.upload_prep import normalize_upload_headers

	if "file" not in (frappe.request.files or {}):
		return {"success": False, "error_key": "idp.emptyFile"}

	uploaded = frappe.request.files["file"]
	raw = uploaded.stream.read() if hasattr(uploaded, "stream") else uploaded.read()
	prep = normalize_upload_headers(
		frappe.utils.cstr(uploaded.filename or "document"),
		frappe.utils.cstr(uploaded.content_type or ""),
		raw or b"",
	)
	if not prep.get("ok"):
		return {"success": False, "error_key": prep.get("error_key") or "idp.file"}

	# Re-inject a clean FileStorage so IDP's MIME/size checks see the real type.
	frappe.request.files = ImmutableMultiDict(
		[
			(
				"file",
				FileStorage(
					stream=BytesIO(prep["content"]),
					filename=prep["file_name"],
					content_type=prep["content_type"],
				),
			)
		]
	)

	from idp.api.upload import upload_document

	try:
		return upload_document()
	except frappe.ValidationError as exc:
		msg = frappe.utils.cstr(exc).lower()
		if "size" in msg:
			return {"success": False, "error_key": "idp.tooLarge"}
		if "empty" in msg:
			return {"success": False, "error_key": "idp.emptyFile"}
		if "unsupported" in msg or "type" in msg:
			return {"success": False, "error_key": "idp.file"}
		return {"success": False, "error_key": "idp.readFailed", "detail": frappe.utils.cstr(exc)[:200]}
	except Exception:
		frappe.log_error(title="TaxMate IDP upload failed", message=frappe.get_traceback())
		return {"success": False, "error_key": "idp.readFailed"}


def _read(file_url: str, target: str, *, use_model: bool = False, company: str | None = None) -> dict:
	from idp.api.extract import extract_document
	from idp.core.exceptions import SecurityError
	from idp.core.security import assert_safe_file_url

	try:
		path = assert_safe_file_url(file_url)
	except SecurityError:
		return {"success": False, "error_key": "idp.file"}
	gate = _file_gate(file_url)
	if gate:
		return {"success": False, "error_key": gate}
	language = _ocr_language(path)
	extracted = None
	if use_model:
		extracted = _read_with_model(file_url, target, language)
	if not extracted:
		extracted = extract_document(file_url=file_url, target_doctype=target, language=language)
	if isinstance(extracted, dict):
		extracted["ocr_language"] = language
		from taxmate.idp.masters import (
			bind_parties_by_trn,
			normalize_extract,
			promote_unresolved_items,
			resolve_counterparty,
			salvage_from_ocr_text,
		)

		try:
			from idp.extractors import extract_content

			text = extract_content(file_url, lang=language).text
			extracted.setdefault("ocr_text", text)
			salvage_from_ocr_text(extracted, text)
		except Exception:
			frappe.log_error(title="TaxMate IDP OCR salvage skipped", message=frappe.get_traceback())

		# Party/address first; item-code fill waits until name lookup runs.
		normalize_extract(extracted, promote_items=False)
		try:
			resolve_counterparty(extracted, company=company)
		except Exception:
			frappe.log_error(title="TaxMate IDP counterparty skipped", message=frappe.get_traceback())
		_bind_known_items(extracted)
		items = (extracted.get("extracted_data") or {}).get("items")
		if isinstance(items, list):
			promote_unresolved_items(items)
		bind_parties_by_trn(extracted)
		_refresh_validation(extracted)
	return extracted


def _read_with_model(file_url: str, target: str, language: str) -> dict | None:
	"""Rule map, then the IDP model when the rules leave required fields empty.

	Returns None when the model is not configured, so the caller stays on rules.
	"""
	from idp.core.config import get_default_company
	from idp.core.exceptions import LLMError
	from idp.extractors import extract_content
	from idp.llm.client import LLMClient
	from idp.mappers import FieldMapper
	from idp.mappers.hybrid_mapper import HybridFieldMapper
	from idp.validators import validate_business_rules, validate_schema

	company = get_default_company()
	try:
		client = LLMClient.from_settings()
		extraction = extract_content(file_url, lang=language)
		mapper = HybridFieldMapper(FieldMapper(), client)
		mapped = mapper.map_fields(
			extraction,
			target,
			company=company,
			user=frappe.session.user,
			source_lang=language,
			output_language="English",
		)
		schema_result = validate_schema(mapped, company)
		biz_warnings = validate_business_rules(mapped, company)
	except LLMError:
		return None
	except Exception:
		frappe.log_error(title="TaxMate IDP model read failed", message=frappe.get_traceback())
		return None
	used = any("llm fallback applied" in str(row) for row in (mapped.warnings or []))
	return {
		"success": True,
		"used_llm": used,
		"extracted_data": {
			"doctype": mapped.doctype,
			"header": mapped.header,
			"items": mapped.items,
		},
		"validation": {
			"is_valid": schema_result.is_valid,
			"errors": [
				{"field": e.field, "message": e.message, "severity": e.severity} for e in schema_result.errors
			],
			"warnings": [
				{"field": w.field, "message": w.message, "severity": w.severity}
				for w in schema_result.warnings
			]
			+ [{"field": "", "message": w, "severity": "warning"} for w in biz_warnings],
			"missing_masters": schema_result.missing_masters,
		},
	}


def _file_gate(file_url: str) -> str | None:
	"""The File row must exist and this user must be allowed to read it."""
	import frappe
	from idp.core.exceptions import IDPPermissionError
	from idp.core.security import check_file_access

	name = frappe.db.get_value("File", {"file_url": file_url}, "name")
	if not name:
		return file_read_error(found=False, allowed=False)
	try:
		check_file_access(frappe.get_doc("File", name))
	except IDPPermissionError:
		return file_read_error(found=True, allowed=False)
	return file_read_error(found=True, allowed=True)


def _ocr_language(path: str) -> str:
	"""Detect a real OCR code from the file on disk. Never pass ``auto`` to Paddle.

	Prefer ``detect_language_isolated`` (subprocess + timeout) when the installed
	IDP build exports it. Older IDP versions only have ``detect_language`` —
	UAT was crashing Scan with ImportError before any OCR ran.
	"""
	from idp.core.constants import OCR_LANGUAGES

	detected = ""
	try:
		from idp.ocr import engine as ocr_engine

		isolated = getattr(ocr_engine, "detect_language_isolated", None)
		detect = getattr(ocr_engine, "detect_language", None)
		if callable(isolated):
			detected = isolated(path) or ""
		elif callable(detect):
			detected = detect(path) or ""
	except Exception:
		detected = ""
	return resolve_ocr_language(detected, set(OCR_LANGUAGES))


def _plan(action: str, target_doctype: str | None, file_url: str | None, query: str | None) -> dict:
	return plan_run(
		_get_surface(),
		action=action,
		target=target_doctype,
		file_name=file_url,
		query=query,
	)


def _context(doctype: str, language: str):
	from idp.tools.base import ToolContext

	return ToolContext(
		conversation_id="dashboard",
		user=frappe.session.user,
		company=get_default_company(),
		target_doctype=doctype,
		ocr_language=language or "en",
	)


def _plain_detail(detail: str) -> str | None:
	"""Drop Desk links and HTML from an ERPNext validation message."""
	import re

	text = re.sub(r"<br\s*/?>", " ", detail or "", flags=re.IGNORECASE)
	text = re.sub(r"<[^>]+>", "", text)
	text = re.sub(r"https?://\S+", "", text)
	text = re.sub(r"\s+", " ", text).strip()
	if re.search(r"entered multiple times", text, re.IGNORECASE):
		return "The same item is on more than one line. Check the item and the unit on each row."
	return text[:400] or None


def _tool_error(result) -> dict:
	"""A failed save is not a failed read.

	create_document turns an empty PermissionError into the literal
	"permission denied". The file was already read. Caller: _save_create.
	"""
	detail = _plain_detail(str(getattr(result, "error", None) or ""))
	code = str(getattr(result, "error_code", None) or "")
	if code == "PERMISSION_DENIED" or (detail or "").lower() == "permission denied":
		return {
			"ok": False,
			"error_key": "idp.propose.failed",
			"detail": (
				"This draft was not saved. A supplier, customer, or item on it "
				"belongs to another company. Save the draft again."
			),
		}
	return {"ok": False, "error_key": "idp.propose.failed", "detail": detail}


def _open_draft(doctype: str, name: str) -> dict | None:
	"""Return an error payload when the named document is missing, hidden, or not a draft."""
	try:
		doc = frappe.get_doc(doctype, name)
	except frappe.DoesNotExistError:
		return {"ok": False, "error_key": "idp.missing"}
	except frappe.PermissionError:
		return {"ok": False, "error_key": "idp.denied"}
	blocked = draft_only_error(getattr(doc, "docstatus", 0))
	if blocked:
		return {"ok": False, "error_key": blocked}
	return None


@frappe.whitelist()
def run(
	action: str,
	target_doctype: str | None = None,
	file_url: str | None = None,
	query: str | None = None,
) -> dict:
	require_login()
	try:
		return _run(action, target_doctype, file_url, query)
	except Exception:
		frappe.log_error(title="TaxMate IDP run failed", message=frappe.get_traceback())
		return {
			"ok": False,
			"step": "review",
			"error_key": "idp.readFailed",
			"detail_key": "idp.readHint",
			"can_save": False,
		}


def _run(
	action: str,
	target_doctype: str | None = None,
	file_url: str | None = None,
	query: str | None = None,
) -> dict:
	planned = _plan(action, target_doctype, file_url, query)
	if not planned.get("ok"):
		return planned
	if action == "search":
		return _search(planned)
	if action == "delete":
		return _preview_delete(planned)
	if action == "create":
		return _run_create(planned, file_url or "")
	extracted = _read(file_url or "", planned["doctype"], use_model=False, company=get_default_company())
	if extracted.get("error_key"):
		return {"ok": False, "error_key": extracted["error_key"]}
	if action == "compare":
		return _compare(planned, extracted, file_url)
	if action == "match":
		return _match(planned, extracted)
	if action == "update":
		return _preview_update(planned, extracted)
	return {"ok": False, "error_key": "idp.pending"}


@frappe.whitelist()
def save(
	action: str,
	target_doctype: str | None = None,
	file_url: str | None = None,
	query: str | None = None,
	fills: str | None = None,
	submit: str | None = None,
	proposals: str | None = None,
	scan_id: str | None = None,
) -> dict:
	"""Apply the job the clerk confirmed. Submit runs only when they ask.

	Create requires ``scan_id`` from a Ready Scan — never re-runs OCR/LLM.
	"""
	require_login()
	planned = _plan(action, target_doctype, file_url, query)
	if not planned.get("ok"):
		return planned
	if action == "create":
		return _save_create(
			planned,
			file_url or "",
			fills=fills,
			submit=submit,
			proposals=proposals,
			scan_id=scan_id,
		)
	if action == "update":
		return _save_update(planned, file_url or "")
	if action == "delete":
		return _save_delete(planned)
	return {"ok": False, "error_key": "idp.pending"}


@frappe.whitelist()
def get_scan(scan_id: str, target_doctype: str | None = None) -> dict:
	"""Poll Scan status / frozen payload. Catalogued for SPA progress."""
	require_login()
	from taxmate.idp import scan as scan_mod
	from taxmate.idp.scan import assert_scan_access, scan_payload

	try:
		doc = assert_scan_access(scan_id)
	except frappe.DoesNotExistError:
		return {"ok": False, "error_key": "idp.missing"}
	except frappe.PermissionError:
		return {"ok": False, "error_key": "idp.denied"}
	payload = scan_payload(doc)
	if doc.status in scan_mod.REVIEW_READY:
		planned = _plan("create", target_doctype or doc.target_doctype, doc.file_url, None)
		if not planned.get("ok"):
			# A finished read with no review must not stay "still reading" on the client.
			payload["ok"] = False
			payload["error_key"] = planned.get("error_key") or "idp.readFailed"
			detail = planned.get("detail") or planned.get("message")
			if detail:
				payload["detail"] = str(detail)[:400]
		else:
			try:
				payload["review"] = _review_from_scan(scan_id, planned, doc.file_url)
			except Exception:
				frappe.log_error(title="TaxMate scan review build failed")
				payload["ok"] = False
				payload["error_key"] = "idp.readFailed"
				payload["detail"] = "The file was read, but the draft could not be prepared. Start over."
	elif doc.status == scan_mod.FAILED:
		payload["ok"] = False
		key = doc.error_key or "idp.readFailed"
		if key == "worker_lost":
			key = "idp.readFailed"
		payload["error_key"] = key
		# Surface worker exception text so the SPA can show more than the generic key.
		detail = (getattr(doc, "error_message", None) or "").strip()
		if detail:
			payload["detail"] = detail[:400]
	return payload


@frappe.whitelist()
def cancel_scan(scan_id: str) -> dict:
	"""Request cancel; worker checks between stages (PR3). Sync path marks Cancelled."""
	require_login()
	from taxmate.idp import scan as scan_mod

	try:
		doc = scan_mod.assert_scan_access(scan_id)
	except frappe.DoesNotExistError:
		return {"ok": False, "error_key": "idp.missing"}
	except frappe.PermissionError:
		return {"ok": False, "error_key": "idp.denied"}
	if doc.status in (*scan_mod.REVIEW_READY, scan_mod.FAILED, scan_mod.CANCELLED, "Created", "Saved", "Saving"):
		return {"ok": True, "scan_id": scan_id, "status": doc.status}
	scan_mod.mark_scan(scan_id, cancel_requested=1, status=scan_mod.CANCELLED, error_key="cancelled")
	return {"ok": True, "scan_id": scan_id, "status": scan_mod.CANCELLED}


def _search(planned: dict) -> dict:
	from idp.tools.search_documents import search_documents

	ctx = _context(planned["doctype"], "en")
	result = search_documents(search_arguments(planned["doctype"], planned["query"]), ctx)
	if not result.success:
		return _tool_error(result)
	rows = (result.data or {}).get("rows") or []
	matches = matches_from_rows(rows, planned.get("route"))
	return {
		"ok": True,
		"step": "review",
		"matches": matches,
		"error_key": None if matches else "idp.none",
	}


def _compare(planned: dict, extracted: dict, file_url: str | None) -> dict:
	from idp.tools.compare_document import compare_document

	header = header_updates((extracted.get("extracted_data") or {}).get("header") or {})
	if not header:
		return {"ok": False, "error_key": "idp.invalid"}
	ctx = _context(planned["doctype"], extracted.get("ocr_language") or "en")
	result = compare_document(
		{
			"doctype": planned["doctype"],
			"name": planned["query"],
			"proposed": header,
			"file_id": file_url,
		},
		ctx,
	)
	if not result.success:
		return _tool_error(result)
	data = result.data or {}
	name = data.get("name")
	route = planned.get("route")
	return {
		"ok": True,
		"step": "review",
		"name": name,
		"route": f"{route}/{name}" if route and name else None,
		"diffs": diffs_from_compare(data.get("differences") or []),
	}


def _match(planned: dict, extracted: dict) -> dict:
	from idp.tools.find_matching_record import find_matching_record

	header = header_updates((extracted.get("extracted_data") or {}).get("header") or {})
	filters = match_filters(header)
	if not filters:
		return {"ok": False, "error_key": "idp.invalid"}
	ctx = _context(planned["doctype"], extracted.get("ocr_language") or "en")
	result = find_matching_record(
		{"doctype": planned["doctype"], "filters": filters, "fields": ["name"], "limit": 20},
		ctx,
	)
	if not result.success:
		return _tool_error(result)
	matches = matches_from_rows((result.data or {}).get("candidates") or [], planned.get("route"))
	return {
		"ok": True,
		"step": "review",
		"matches": matches,
		"error_key": None if matches else "idp.none",
	}


def _preview_update(planned: dict, extracted: dict) -> dict:
	from idp.tools.update_document import update_document

	blocked = _open_draft(planned["doctype"], planned["query"])
	if blocked:
		return blocked
	updates = header_updates((extracted.get("extracted_data") or {}).get("header") or {})
	if not updates:
		return {"ok": False, "error_key": "idp.invalid"}
	ctx = _context(planned["doctype"], extracted.get("ocr_language") or "en")
	result = update_document(
		{
			"doctype": planned["doctype"],
			"name": planned["query"],
			"updates": updates,
			"dry_run": True,
		},
		ctx,
	)
	if not result.success:
		return _tool_error(result)
	diffs = diffs_from_update((result.data or {}).get("diff") or (result.data or {}).get("rows") or [])
	# update_document keeps the diff on the card when data uses another key.
	if not diffs and result.card:
		diffs = diffs_from_update((result.card or {}).get("diff") or [])
	name = planned["query"]
	route = planned.get("route")
	return {
		"ok": True,
		"step": "review",
		"name": name,
		"route": f"{route}/{name}" if route else None,
		"diffs": diffs,
		"can_save": bool(diffs),
		"save_key": planned.get("save_key"),
		"error_key": None if diffs else "idp.same",
	}


def _preview_delete(planned: dict) -> dict:
	blocked = _open_draft(planned["doctype"], planned["query"])
	if blocked:
		return blocked
	name = planned["query"]
	route = planned.get("route")
	return {
		"ok": True,
		"step": "review",
		"name": name,
		"route": f"{route}/{name}" if route else None,
		"can_delete": True,
		"save_key": planned.get("save_key"),
		"lines": [{"label_key": "idp.query.doc", "value": name}],
	}


def find_duplicate_invoice(
	doctype: str,
	header: dict[str, Any],
	company: str | None = None,
) -> str | None:
	"""Return the name of an existing active draft/submitted document matching this invoice."""
	import frappe

	if not isinstance(header, dict) or not doctype:
		return None
	from taxmate.utils.company import get_default_company

	active = get_default_company()
	if (
		not active
		or (company and company != active)
		or (header.get("company") and header["company"] != active)
	):
		return None
	company = active
	if doctype == "Purchase Invoice":
		bill_no = str(header.get("bill_no") or "").strip()
		supplier = str(header.get("supplier") or "").strip()
		if not bill_no or not supplier:
			return None
		filters: dict[str, Any] = {
			"bill_no": bill_no,
			"supplier": supplier,
			"docstatus": ["<", 2],
		}
		if company:
			filters["company"] = company
		match = frappe.get_list("Purchase Invoice", filters=filters, pluck="name", limit=1)
		match = match[0] if match else None
		return str(match) if match else None

	if doctype == "Sales Invoice":
		po_no = str(header.get("po_no") or "").strip()
		customer = str(header.get("customer") or "").strip()
		if po_no and customer:
			filters = {
				"po_no": po_no,
				"customer": customer,
				"docstatus": ["<", 2],
			}
			if company:
				filters["company"] = company
			match = frappe.get_list("Sales Invoice", filters=filters, pluck="name", limit=1)
			match = match[0] if match else None
			return str(match) if match else None

	return None


def _review_from_scan(scan_id: str, planned: dict, file_url: str | None = None) -> dict:
	from taxmate.idp import scan as scan_mod

	doc = scan_mod.assert_scan_access(scan_id)
	extracted = scan_mod.frozen_extracted(doc)
	review = review_from_extract(extracted, route=planned.get("route"))
	review["file_url"] = file_url or doc.file_url
	review["scan_id"] = scan_id
	review["save_key"] = planned.get("save_key")
	review["used_llm"] = bool(extracted.get("used_llm"))
	review["status"] = doc.status
	_prefill_writes(review)

	target_dt = str(planned.get("doctype") or doc.target_doctype or "").strip()
	raw_hdr = (extracted.get("extracted_data") or {}).get("header") or {}
	dup = find_duplicate_invoice(target_dt, raw_hdr, doc.company)
	if dup:
		review["existing_document"] = dup
		review["is_duplicate"] = True
		bill = raw_hdr.get("bill_no") or raw_hdr.get("po_no") or ""
		review["duplicate_warning"] = f"A {target_dt} ({dup}) with reference '{bill}' already exists."
	return review


def _run_create(planned: dict, file_url: str) -> dict:
	"""Enqueue OCR-once Scan; return scan_id immediately for polling."""
	from taxmate.idp import scan as scan_mod
	from taxmate.idp.jobs import enqueue_scan

	if not file_url:
		return {"ok": False, "error_key": "idp.file"}
	if _file_gate(file_url) or not get_default_company():
		return {"ok": False, "error_key": "idp.denied"}
	digest = scan_mod.file_sha256(file_url)
	if digest:
		saved = scan_mod.find_saved_scan(
			file_sha256_hex=digest, target_doctype=planned["doctype"]
		)
		if saved:
			doc_name = str(saved.get("created_document") or "").strip()
			doctype = str(saved.get("created_doctype") or planned["doctype"]).strip()
			route = planned.get("route")
			return {
				"ok": True,
				"step": "saved",
				"doctype": doctype,
				"name": doc_name,
				"route": f"{route}/{doc_name}" if route and doc_name else None,
				"scan_id": saved.get("name"),
				"duplicate": True,
				"detail": f"This document was already scanned and saved as {doc_name}.",
			}
		existing = scan_mod.find_ready_scan(
			file_sha256_hex=digest, target_doctype=planned["doctype"]
		)
		if existing:
			return _review_from_scan(existing, planned, file_url)

	try:
		scan_id = scan_mod.persist_scan(
			file_url=file_url,
			target_doctype=planned["doctype"],
			extracted={},
			file_sha256_hex=digest,
			status=scan_mod.EXTRACTING,
		)
	except frappe.PermissionError:
		return {"ok": False, "error_key": "idp.denied"}
	except Exception as exc:
		frappe.log_error(title="TaxMate IDP persist scan failed", message=frappe.get_traceback())
		kind = type(exc).__name__
		return {"ok": False, "error_key": "idp.readFailed", "detail": f"Could not create Scan ({kind})"}

	try:
		enqueue_scan(
			scan_id=scan_id,
			file_url=file_url,
			target_doctype=planned["doctype"],
			user=frappe.session.user,
		)
	except frappe.PermissionError:
		raise
	except Exception:
		frappe.log_error(title="TaxMate IDP enqueue failed", message=frappe.get_traceback())
		# Inline OCR-once so the clerk is not stuck without a worker.
		from taxmate.idp.pipeline import read_once

		extracted = read_once(
			file_url,
			planned["doctype"],
			use_model=True,
			company=frappe.db.get_value(scan_mod.SCAN_DOCTYPE, scan_id, "company"),
		)
		if extracted.get("error_key"):
			scan_mod.mark_scan(
				scan_id, status=scan_mod.FAILED, error_key=extracted["error_key"]
			)
			return {"ok": False, "error_key": extracted["error_key"], "scan_id": scan_id}
		doc = frappe.get_doc(scan_mod.SCAN_DOCTYPE, scan_id)
		doc.status = scan_mod.REVIEW
		doc.extraction_data = extracted
		doc.ocr_text = (extracted.get("ocr_text") or "")[:200000]
		doc.path_taken = "hybrid" if extracted.get("used_llm") else "rule"
		doc.field_confidence_json = extracted.get("field_confidence") or {}
		doc.save(ignore_permissions=False)
		return _review_from_scan(scan_id, planned, file_url)

	return {
		"ok": True,
		"step": "processing",
		"scan_id": scan_id,
		"file_url": file_url,
		"status": scan_mod.EXTRACTING,
		"can_save": False,
		"save_key": planned.get("save_key"),
	}


def _save_create(
	planned: dict,
	file_url: str,
	*,
	fills: str | None,
	submit: str | None,
	proposals: str | None = None,
	scan_id: str | None = None,
) -> dict:
	from taxmate.idp import scan as scan_mod
	from taxmate.idp.masters import (
		align_scanned_items,
		apply_created_links,
		build_proposals,
		create_confirmed,
		merge_proposal_values,
		party_proposals_for_company,
		proposals_complete,
		release_address_links,
		release_currency_company,
		scope_extract_to_company,
		split_missing,
	)

	if not scan_id:
		return {"ok": False, "error_key": "idp.missing", "detail": "scan_id required"}
	try:
		scan_doc = scan_mod.assert_scan_access(scan_id)
	except frappe.DoesNotExistError:
		return {"ok": False, "error_key": "idp.missing"}
	except frappe.PermissionError:
		return {"ok": False, "error_key": "idp.denied"}
	if (
		(file_url and scan_doc.file_url != file_url)
		or scan_doc.target_doctype != planned["doctype"]
		or scan_doc.user != frappe.session.user
	):
		return {"ok": False, "error_key": "idp.denied"}
	if scan_doc.status == scan_mod.CANCELLED or scan_doc.cancel_requested:
		return {"ok": False, "error_key": "cancelled"}
	if scan_doc.status == scan_mod.FAILED:
		return {"ok": False, "error_key": scan_doc.error_key or "idp.readFailed"}
	# Row lock: a double click or two tabs on one scan wait here, and the second
	# sees the first one's draft instead of creating another.
	locked = scan_mod.lock_scan(scan_id)
	if not locked:
		return {"ok": False, "error_key": "idp.missing"}
	scan_doc.created_document = locked.created_document
	scan_doc.created_doctype = locked.created_doctype
	scan_doc.status = locked.status
	linked = str(scan_doc.created_document or "").strip()
	if linked:
		doctype = str(scan_doc.created_doctype or planned.get("doctype") or "").strip()
		if scan_doc.status in scan_mod.REVIEW_READY | {"Saving"}:
			try:
				scan_mod.mark_scan(
					scan_id,
					status="Saved",
					created_doctype=doctype,
					created_document=linked,
				)
			except Exception:
				frappe.log_error(title="TaxMate IDP scan link failed", message=frappe.get_traceback())
		route = planned.get("route")
		return {
			"ok": True,
			"step": "saved",
			"doctype": doctype,
			"name": linked,
			"route": f"{route}/{linked}" if route and linked else None,
			"scan_id": scan_id,
		}
	if scan_doc.status not in scan_mod.REVIEW_READY:
		return {"ok": False, "error_key": "idp.pending"}
	extracted = scan_mod.frozen_extracted(scan_doc)
	if not extracted or extracted.get("error_key"):
		return {"ok": False, "error_key": (extracted or {}).get("error_key") or "idp.readFailed"}
	# Prefer Scan file_url when client omitted it.
	file_url = file_url or scan_doc.file_url or ""
	valid_company = getattr(scan_doc, "company", None) or get_default_company()
	release_currency_company(extracted, valid_company=valid_company)
	release_address_links(extracted)
	# Another company's supplier/item must not ride into this draft.
	scope_extract_to_company(extracted)
	_creatable, blocked = split_missing((extracted.get("validation") or {}).get("missing_masters"))
	if blocked:
		named = []
		for row in blocked:
			kind = str(row.get("doctype") or "").strip()
			name = str(row.get("name") or "").strip()
			named.append(f"{kind}: {name}" if kind and name else (kind or name))
		return {
			"ok": False,
			"error_key": "idp.notice.masters",
			"detail": "; ".join(n for n in named if n) or None,
		}
	# Trust the clerk's confirmed cards from the panel. A second LLM read can
	# rename parties/items and break key-based merge, which looked like Save
	# doing nothing while returning needConsent.
	client_props = _coerce_proposal_defaults(_proposals(proposals))
	client_ready = bool(client_props) and proposals_complete(client_props)
	if client_ready:
		pending = client_props
	else:
		pending = merge_proposal_values(build_proposals(extracted), client_props)
	target_doctype = planned.get("doctype")
	if pending:
		made = create_confirmed(pending, target_doctype=target_doctype)
		if not made.get("ok"):
			return {
				"ok": False,
				"error_key": made.get("error_key") or "idp.propose.failed",
				"detail": made.get("detail"),
			}
		apply_created_links(extracted, made.get("created") or {})
		_refresh_validation(extracted)
		release_address_links(extracted)
	align_scanned_items(extracted)
	scope_extract_to_company(extracted)
	extras = party_proposals_for_company(extracted)
	if extras:
		made = create_confirmed(extras, target_doctype=target_doctype)
		if not made.get("ok"):
			return {
				"ok": False,
				"error_key": made.get("error_key") or "idp.propose.failed",
				"detail": made.get("detail"),
			}
		apply_created_links(extracted, made.get("created") or {})
		_refresh_validation(extracted)
		release_address_links(extracted)
	# Re-read leftovers only block when the clerk did not send complete cards.
	# After create+stamp, draft_instructions keeps the confirmed cards so
	# ERPNext schema noise cannot soft-fail as idp.invalid.
	if build_proposals(extracted) and not client_ready:
		return {"ok": False, "error_key": "idp.propose.needConsent"}
	instructions = draft_instructions(
		extracted, proposals=client_props if client_ready else pending or []
	)
	if not instructions.get("ok"):
		return instructions
	doctype = str(instructions.get("doctype") or "")
	header, items = finish_draft(
		instructions["header"],
		instructions.get("items") or [],
		_fills(fills),
		_draft_defaults(instructions.get("items") or [], doctype),
	)
	from taxmate.idp.masters import (
		bind_typed_customer,
		ensure_named_items,
		fold_printed_discounts,
		keep_supplier_invoice_date,
	)

	bind_typed_customer(header, doctype)
	keep_supplier_invoice_date(header, doctype)
	fold_printed_discounts(header, items)
	ensure_named_items(items)
	printed_vat = header.get("tax_total") or header.get("total_taxes_and_charges")
	scanned_header = (extracted.get("extracted_data") or {}).get("header") or {}
	printed_grand = (
		header.get("grand_total")
		or header.get("rounded_total")
		or scanned_header.get("grand_total")
		or scanned_header.get("rounded_total")
	)
	header, items = _document_fields(doctype, header, items)
	instructions["header"] = header
	instructions["items"] = items
	instructions["submit"] = False

	# Prevent duplicate draft/submitted invoices for the same bill number and supplier
	company = scan_doc.company
	if (
		not company
		or company != get_default_company()
		or (header.get("company") and header["company"] != company)
	):
		return {"ok": False, "error_key": "idp.denied"}
	header["company"] = company
	duplicate = find_duplicate_invoice(doctype, header, company=company)
	if duplicate:
		route = planned.get("route")
		ref_label = header.get("bill_no") or header.get("po_no") or ""
		party_label = header.get("supplier") or header.get("customer") or ""
		return {
			"ok": False,
			"error_key": "idp.duplicateInvoice",
			"detail": f"{doctype} {duplicate} already exists for {party_label} with reference '{ref_label}'.",
			"route": f"{route}/{duplicate}" if route else None,
			"name": duplicate,
			"duplicate": True,
		}

	from idp.tools.create_document import create_document

	ctx = _context(doctype, extracted.get("ocr_language") or "en")
	result = create_document(instructions, ctx)
	if not result.success:
		return _tool_error(result)
	name = (result.data or {}).get("name")
	if name:
		# VAT-inclusive slip prices must not be taxed again: once on the
		# template rows, again after any VAT row the stamp adds.
		_quietly(_reconcile_printed_totals, doctype, name, printed_grand, printed_vat)
		_quietly(_ensure_printed_vat, doctype, name, printed_vat, printed_grand)
		_quietly(_reconcile_printed_totals, doctype, name, printed_grand, printed_vat)
		# Only the Scan's own file: never a client-sent URL under ignore_permissions.
		_quietly(_attach_scan_file, doctype, name, scan_doc.file_url)
	route = planned.get("route")
	if scan_id and name:
		try:
			scan_mod.mark_scan(
				scan_id,
				status="Created",  # IDP Document Log audit status
				created_doctype=instructions["doctype"],
				created_document=name,
			)
		except Exception:
			frappe.log_error(title="TaxMate IDP scan link failed", message=frappe.get_traceback())
	payload = {
		"ok": True,
		"step": "saved",
		"doctype": instructions["doctype"],
		"name": name,
		"route": f"{route}/{name}" if route and name else None,
		"docstatus": (result.data or {}).get("docstatus"),
		"scan_id": scan_id,
	}
	if not submit_requested(submit) or not name:
		return payload
	# Draft must be visible to submit() in this same request before the auto-commit.
	frappe.db.commit()  # nosemgrep
	try:
		from taxmate.api.workflow import submit as submit_doc

		submitted = submit_doc({"doctype": instructions["doctype"], "name": name})
	except Exception as exc:
		payload["error_key"] = "idp.submitFailed"
		payload["detail"] = _plain_detail(str(exc))
		return payload
	payload["step"] = "submitted"
	payload["docstatus"] = submitted.get("docstatus") if isinstance(submitted, dict) else payload["docstatus"]
	return payload


def _proposals(raw: str | None) -> list[dict]:
	import json

	if not raw:
		return []
	try:
		data = json.loads(raw)
	except (TypeError, ValueError):
		return []
	if not isinstance(data, list):
		return []
	return [row for row in data if isinstance(row, dict)]


def _coerce_proposal_defaults(proposals: list[dict]) -> list[dict]:
	"""Fill Type when the select was left blank — empty Type was blocking Save."""
	out: list[dict] = []
	for row in proposals:
		entry = dict(row)
		doctype = str(entry.get("doctype") or "")
		default_type = "Company"
		type_field = (
			"supplier_type" if doctype == "Supplier" else "customer_type" if doctype == "Customer" else None
		)
		if type_field:
			fields = []
			for field in entry.get("required_fields") or []:
				item = dict(field) if isinstance(field, dict) else field
				if isinstance(item, dict) and item.get("field") == type_field and not str(item.get("value") or "").strip():
					item["value"] = default_type
				fields.append(item)
			entry["required_fields"] = fields
		out.append(entry)
	return out


def _fills(raw: str | None) -> dict:
	import json

	if not raw:
		return {}
	try:
		data = json.loads(raw)
	except (TypeError, ValueError):
		return {}
	if not isinstance(data, dict):
		return {}
	return {str(key): value for key, value in data.items()}


def _bind_known_items(extracted: dict) -> None:
	from taxmate.idp.post_map import bind_known_items

	bind_known_items(extracted)


def _refresh_validation(extracted: dict) -> None:
	from taxmate.idp.post_map import refresh_validation

	refresh_validation(extracted)



def _document_fields(doctype: str, header: dict, items: list) -> tuple[dict, list]:
	if not doctype or not frappe.db.exists("DocType", doctype):
		return header, items
	meta = frappe.get_meta(doctype)
	parent = {df.fieldname for df in meta.fields}
	child_field = meta.get_field("items")
	child: set[str] = set()
	if child_field and child_field.options:
		child = {df.fieldname for df in frappe.get_meta(child_field.options).fields}
	return keep_known_fields(header, items, parent, child)


def _quietly(step, *args) -> None:
	"""Run one post-create step; a failure is logged and never reaches the clerk.

	The draft is already saved. Each step stands alone so one failure does not
	skip the next, and messages a failed step queued are dropped.
	"""
	queued = len(getattr(frappe.local, "message_log", None) or [])
	savepoint = f"idp_{step.__name__}"
	frappe.db.savepoint(savepoint)
	try:
		step(*args)
	except Exception:
		# Undo this step's partial writes so the draft stays as created.
		frappe.db.rollback(save_point=savepoint)
		frappe.log_error(title=f"TaxMate IDP {step.__name__} failed", message=frappe.get_traceback())
		if getattr(frappe.local, "message_log", None):
			del frappe.local.message_log[queued:]
	else:
		frappe.db.release_savepoint(savepoint)


def _reconcile_printed_totals(doctype: str, name: str, printed_grand, printed_vat=None) -> bool:
	"""Mark tax rows "included in print rate" when lines already carry the VAT.

	The slip's gross prices then stay as printed and ERPNext backs the VAT out,
	so the draft total equals what was paid instead of 5% more. Saved only when
	the VAT backed out equals the VAT printed: a mixed-rate slip or a misread
	total stays as it was, visible for review.
	"""
	from frappe.utils import flt

	from taxmate.idp.reconcile import INCLUSIVE, can_be_inclusive, vat_decision, vat_matches

	grand, vat = flt(printed_grand), flt(printed_vat)
	if grand <= 0 or vat <= 0 or not name or doctype not in ("Purchase Invoice", "Sales Invoice"):
		return False
	doc = frappe.get_doc(doctype, name)
	if doc.docstatus != 0 or not doc.taxes or any(row.included_in_print_rate for row in doc.taxes):
		return False
	decision = vat_decision(
		line_total=flt(doc.total),
		draft_grand=flt(doc.grand_total),
		printed_grand=grand,
		printed_vat=vat,
	)
	if decision != INCLUSIVE or not can_be_inclusive([row.as_dict() for row in doc.taxes]):
		return False
	for row in doc.taxes:
		row.included_in_print_rate = 1
	doc.calculate_taxes_and_totals()
	if not vat_matches(draft_vat=flt(doc.total_taxes_and_charges), printed_vat=vat):
		return False
	doc.save()
	return True


def _attach_scan_file(doctype: str, name: str, file_url: str | None) -> None:
	"""Attach the scanned file to the document, the way Desk's Attach does."""
	if not (doctype and name and file_url):
		return
	if frappe.db.exists(
		"File", {"file_url": file_url, "attached_to_doctype": doctype, "attached_to_name": name}
	):
		return
	source = frappe.db.get_value("File", {"file_url": file_url}, ["file_name", "is_private"], as_dict=True)
	frappe.get_doc(
		{
			"doctype": "File",
			"file_url": file_url,
			"file_name": (source or {}).get("file_name") or file_url.rsplit("/", 1)[-1],
			"is_private": 1 if source is None else (source.get("is_private") or 0),
			"attached_to_doctype": doctype,
			"attached_to_name": name,
		}
	).insert(ignore_permissions=True)


def _ensure_printed_vat(doctype: str, name: str, vat_amount, printed_grand=None) -> None:
	"""Put the VAT printed on the slip onto the draft.

	Lines may be net (the read split the VAT out) or gross (prices as printed on
	a till slip). On gross lines the VAT row is added "included in print rate",
	so ERPNext backs it out of the prices instead of adding it on top.
	"""
	from frappe.utils import flt

	from taxmate.idp.reconcile import TOLERANCE, implied_rate, vat_matches

	vat = flt(vat_amount)
	if vat <= 0 or not name or doctype not in ("Purchase Invoice", "Sales Invoice"):
		return
	doc = frappe.get_doc(doctype, name)
	if doc.docstatus != 0:
		return
	if doc.taxes:
		if any(row.included_in_print_rate for row in doc.taxes):
			# VAT is backed out of gross prices; an Actual row cannot be inclusive.
			return
		# A 5% template can round one fils away from the figure printed on the invoice.
		current = flt(doc.total_taxes_and_charges)
		if abs(current - vat) < 0.001 or len(doc.taxes) != 1 or abs(current - vat) > 0.05:
			return
		row = doc.taxes[0]
		row.charge_type = "Actual"
		row.tax_amount = vat
		row.rate = 0
		doc.save()
		return
	grand = flt(printed_grand)
	gross_lines = grand > 0 and abs(flt(doc.total) - grand) <= TOLERANCE
	from taxmate.api.accounts import _stamp_default_taxes

	party = "Supplier" if doctype == "Purchase Invoice" else "Customer"
	details: dict = {}
	_stamp_default_taxes(details, doctype, doc.company, party)
	if details.get("taxes_and_charges"):
		doc.taxes_and_charges = details["taxes_and_charges"]
	for row in details.get("taxes") or []:
		doc.append("taxes", row)
	if not doc.taxes:
		account = frappe.db.get_value(
			"Account",
			{"company": doc.company, "account_type": "Tax", "is_group": 0},
			"name",
		)
		if not account:
			return
		rate = implied_rate(gross_total=flt(doc.total), vat=vat) if gross_lines else None
		row = {
			"account_head": account,
			"description": "VAT",
			"add_deduct_tax": "Add",
			"category": "Total",
		}
		if rate:
			# Gross till-slip prices: back the VAT out instead of adding it again.
			row.update({"charge_type": "On Net Total", "rate": rate, "included_in_print_rate": 1})
		else:
			row.update({"charge_type": "Actual", "tax_amount": vat})
		doc.append("taxes", row)
		if rate:
			doc.calculate_taxes_and_totals()
			if not vat_matches(draft_vat=flt(doc.total_taxes_and_charges), printed_vat=vat):
				# Mixed rates or a misread: book the printed figure as is, visibly.
				doc.taxes[-1].update(
					{"charge_type": "Actual", "rate": 0, "tax_amount": vat, "included_in_print_rate": 0}
				)
	doc.save()


def _customer_names() -> list[str]:
	try:
		rows = frappe.get_all(
			"Customer",
			fields=["name", "customer_name"],
			limit=200,
			order_by="modified desc",
		)
	except Exception:
		return []
	names: list[str] = []
	for row in rows:
		label = str(row.customer_name or row.name or "").strip()
		if label and label not in names:
			names.append(label)
	return names


def _prefill_writes(review: dict) -> None:
	defaults = _draft_defaults([])
	for row in review.get("writes") or []:
		if row.get("field") == "customer" and not row.get("options"):
			row["options"] = _customer_names()
		if row.get("value"):
			continue
		if row.get("field") == "cost_center" and defaults.get("cost_center"):
			row["value"] = defaults["cost_center"]
		if row.get("field") == "vat_emirate" and defaults.get("vat_emirate"):
			row["value"] = defaults["vat_emirate"]


def _draft_defaults(items: list, doctype: str = "") -> dict:
	from taxmate.utils.company import can_use_company

	company = get_default_company()
	if company and not can_use_company(company):
		company = None
	if not company:
		fallback = frappe.db.get_single_value("Global Defaults", "default_company")
		if fallback and can_use_company(fallback):
			company = fallback
	uoms = {}
	for row in items:
		if not isinstance(row, dict):
			continue
		code = row.get("item_code")
		if code and code not in uoms:
			uoms[code] = frappe.db.get_value("Item", code, "stock_uom") or ""
	purchase = doctype.startswith("Purchase") or doctype == "Supplier Quotation"
	return {
		"company": company or "",
		"cost_center": frappe.db.get_value("Company", company, "cost_center") if company else "",
		"currency": frappe.db.get_value("Company", company, "default_currency") if company else "",
		"income_account": frappe.db.get_value("Company", company, "default_income_account")
		if company
		else "",
		"expense_account": (
			frappe.db.get_value("Company", company, "default_expense_account") if company and purchase else ""
		),
		"selling_price_list": frappe.db.get_single_value("Selling Settings", "selling_price_list") or "",
		"buying_price_list": (
			frappe.db.get_single_value("Buying Settings", "buying_price_list") or "" if purchase else ""
		),
		"vat_emirate": _company_emirate(company or ""),
		"item_uom": uoms,
	}


def _company_emirate(company: str) -> str:
	if not company:
		return ""
	parents = frappe.get_all(
		"Dynamic Link",
		filters={"link_doctype": "Company", "link_name": company, "parenttype": "Address"},
		pluck="parent",
	)
	for name in parents:
		emirate = frappe.db.get_value("Address", name, "emirate")
		if emirate:
			return emirate
	return ""


def _save_update(planned: dict, file_url: str) -> dict:
	blocked = _open_draft(planned["doctype"], planned["query"])
	if blocked:
		return blocked
	extracted = _read(file_url, planned["doctype"], company=get_default_company())
	if extracted.get("error_key"):
		return {"ok": False, "error_key": extracted["error_key"]}
	updates = header_updates((extracted.get("extracted_data") or {}).get("header") or {})
	if not updates:
		return {"ok": False, "error_key": "idp.invalid"}
	from idp.tools.update_document import update_document

	ctx = _context(planned["doctype"], extracted.get("ocr_language") or "en")
	result = update_document(
		{
			"doctype": planned["doctype"],
			"name": planned["query"],
			"updates": updates,
			"dry_run": False,
		},
		ctx,
	)
	if not result.success:
		return _tool_error(result)
	name = planned["query"]
	route = planned.get("route")
	return {
		"ok": True,
		"step": "saved",
		"doctype": planned["doctype"],
		"name": name,
		"route": f"{route}/{name}" if route else None,
	}


def _save_delete(planned: dict) -> dict:
	blocked = _open_draft(planned["doctype"], planned["query"])
	if blocked:
		return blocked
	from idp.tools.delete_document import delete_document

	ctx = _context(planned["doctype"], "en")
	result = delete_document(
		{
			"doctype": planned["doctype"],
			"name": planned["query"],
			"confirm": True,
			"reason": "Deleted from the TaxMate dashboard",
		},
		ctx,
	)
	if not result.success:
		return _tool_error(result)
	return {"ok": True, "step": "deleted", "name": planned["query"]}
