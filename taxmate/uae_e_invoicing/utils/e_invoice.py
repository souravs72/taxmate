"""UAE e-invoice orchestration: generate, submit to ASP, track status."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.utils import now_datetime
from frappe.utils.file_manager import get_content_hash, save_file

from taxmate.uae_e_invoicing.utils.pint_ae import build_pint_ae_payload, payload_to_json

# ASP status strings (lowercased) -> TaxMate status.
# Includes Complyance Unify ``data.state`` values for defense in depth when
# callers pass the raw state instead of the adapter's mapped ``status``.
ASP_STATUS_MAP = {
	"submitted": "Submitted",
	"validated": "Submitted",
	"processing": "Submitted",
	"delivery_success": "Submitted",
	"delivery_failed": "Submitted",
	"accepted": "Accepted",
	"delivered": "Accepted",
	"final_valid": "Accepted",
	"rejected": "Rejected",
	"final_invalid": "Rejected",
	"failed": "Failed",
}


def map_asp_status(asp_status: str | None) -> str | None:
	"""Map an ASP status or Complyance state onto a TaxMate e-invoice status."""
	key = str(asp_status or "").strip()
	if not key:
		return None
	# Adapter may already return TaxMate title-case.
	if key in ("Queued", "Submitted", "Accepted", "Rejected", "Failed"):
		return key
	return ASP_STATUS_MAP.get(key.lower())


def _check_selected_company(company):
	if frappe.session.user != "Administrator":
		from taxmate.api.resource import assert_company_read

		assert_company_read(company)


def get_api():
	"""Complyance is the only ASP. Payloads stay PINT-AE, the UAE specification."""
	from taxmate.uae_e_invoicing.api_classes.complyance import ComplyanceAPI

	return ComplyanceAPI()


def is_e_invoice_applicable(doc) -> bool:
	if doc.doctype not in ("Sales Invoice", "Purchase Invoice"):
		return False
	if not frappe.db.has_column("Company", "uae_e_invoice_enabled"):
		return False
	if not frappe.db.get_value("Company", doc.company, "uae_e_invoice_enabled"):
		return False
	if doc.doctype == "Purchase Invoice" and not doc.get("uae_submit_to_fta"):
		return False
	if doc.doctype == "Sales Invoice" and _excluded(doc):
		return False
	return True


def _exclude_b2c() -> bool:
	from taxmate.uae_e_invoicing.utils.mandate import setting_on

	return setting_on("exclude_b2c_e_invoices", default=1)


def _excluded(doc):
	from frappe.utils import getdate

	from taxmate.uae_e_invoicing.utils.mandate import group_excluded, is_b2c_party

	capacity = doc.get("uae_buyer_capacity")
	if doc.get("uae_voluntary_exchange"):
		return False
	when = doc.get("uae_transaction_date") or doc.get("posting_date")
	excluded = (is_b2c_party(None, capacity) and _exclude_b2c()) or (
		when and group_excluded(getdate(when), capacity)
	)
	if excluded and not (doc.get("uae_scope_reference") or "").strip():
		frappe.throw(_("Record evidence for the e-invoice exclusion."))
	return bool(excluded)


def _transmission_due(doc, issued):
	from frappe.utils import getdate

	from taxmate.uae.filing import holidays
	from taxmate.uae_e_invoicing.utils.mandate import sla_due_date

	start = getdate(doc.get("uae_transaction_date") or issued)
	commercial = not frappe.db.get_value("Company", doc.company, "tax_id")
	return sla_due_date(
		start, commercial=commercial, holidays=holidays(doc.company, start) if commercial else set()
	)


@frappe.whitelist(methods=["POST"])
def generate_e_invoice(docname: str, doctype: str = "Sales Invoice", throw: bool = True):
	"""Generate the PINT-AE payload, submit to the ASP, and log the result."""
	if doctype not in ("Sales Invoice", "Purchase Invoice"):
		frappe.throw(_("E-invoicing is only supported for Sales Invoice and Purchase Invoice."))
	doc = frappe.get_doc(doctype, docname)
	doc.check_permission("submit")
	_check_selected_company(doc.company)

	if not is_e_invoice_applicable(doc):
		if doc.doctype == "Sales Invoice" and _excluded(doc):
			msg = _("This transaction is excluded from mandatory electronic exchange.")
		else:
			msg = _("UAE e-invoicing is not enabled for company {0}.").format(doc.company)
		if throw:
			frappe.throw(msg)
		frappe.msgprint(msg)
		return None

	if doc.docstatus != 1:
		frappe.throw(_("{0} must be submitted before generating an e-invoice.").format(doctype))

	if doc.get("uae_e_invoice_status") in ("Queued", "Generated", "Submitted", "Accepted"):
		frappe.throw(_("E-invoice already submitted for {0}.").format(doc.name))

	return generate_and_submit(doc)


def generate_and_submit(doc) -> str:
	"""Build payload, create/update the log, submit to the ASP."""
	from frappe.utils.synchronization import filelock

	# Serialize first UUID assignment per invoice (concurrent submit race)
	lock_name = f"uae_e_invoice_submit_{doc.doctype}_{doc.name}"
	with filelock(lock_name, timeout=60):
		current = frappe.db.get_value(
			doc.doctype,
			doc.name,
			["docstatus", "uae_e_invoice_status", "uae_e_invoice_log"],
			as_dict=True,
			for_update=True,
		)
		if (
			not current
			or current.docstatus != 1
			or current.uae_e_invoice_status in ("Generated", "Submitted", "Accepted", "Rejected", "Cancelled")
		):
			frappe.throw(_("This invoice is no longer eligible for transmission."))
		matches = frappe.db.get_values(
			"UAE E-Invoice Log",
			{"reference_doctype": doc.doctype, "reference_name": doc.name},
			["name", "company", "uuid", "status", "asp_document_id", "absence_reference"],
			limit=2,
			as_dict=True,
			for_update=True,
		)
		if len(matches) > 1 or (matches and matches[0].company != doc.company):
			frappe.throw(_("Reconcile the transmission logs for this invoice before continuing."))
		existing = matches[0] if matches else None
		if current.uae_e_invoice_log and (not existing or current.uae_e_invoice_log != existing.name):
			frappe.throw(_("Reconcile the linked e-invoice log before continuing."))
		if existing and not retry_authorized(existing):
			frappe.throw(_("Reconcile the fiscal UUID with the provider before another transmission."))
		if existing:
			doc.uae_e_invoice_log = existing.name
		reuse_uuid = _existing_log_uuid(doc)

		if doc.doctype == "Purchase Invoice":
			from taxmate.uae_e_invoicing.utils.purchase_transaction_data import (
				build_purchase_pint_ae_payload,
			)

			doc_uuid, payload = build_purchase_pint_ae_payload(doc, doc_uuid=reuse_uuid)
		else:
			doc_uuid, payload = build_pint_ae_payload(doc, doc_uuid=reuse_uuid)

		payload_json = payload_to_json(payload)
		log = _get_or_create_log(doc, doc_uuid, payload_json)

	_archive_attachment(
		("UAE E-Invoice Log", log.name),
		f"{doc.name}-uae-e-invoice.json",
		payload_json.encode("utf-8"),
	)

	try:
		api = get_api()
		result = api.submit_invoice(payload)
		if not isinstance(result, dict) or not str(result.get("document_id") or "").strip():
			frappe.throw(_("No provider document ID was returned. Reconcile the fiscal UUID before retrying."))
	except Exception as e:
		frappe.log_error(
			title=f"UAE e-invoice submission failed for {doc.name}",
			message=frappe.get_traceback(),
		)
		log.db_set(
			{
				"status": "Failed",
				"error_message": str(e)[:500],
			},
			update_modified=False,
		)
		_set_invoice_status(doc, "Failed", log.name)
		return log.name

	status = map_asp_status(result.get("status")) or "Submitted"
	updates = {
		"status": status,
		"asp_document_id": result.get("document_id"),
		"submitted_on": log.get("submitted_on") or now_datetime(),
		"error_message": None,
		"response_json": frappe.as_json(result.get("raw") or result),
	}
	if status == "Accepted":
		updates["accepted_on"] = now_datetime()
	log.db_set(updates, update_modified=False)
	_set_invoice_status(doc, status, log.name)

	if status == "Accepted" and result.get("document_id"):
		_enqueue_fetch_documents(log.name)

	return log.name


@frappe.whitelist(methods=["POST"])
def sync_status_from_asp(log_name: str) -> str | None:
	"""Poll ASP for current status and apply locally.

	Returns the mapped TaxMate status string, or None if poll/mapping failed.
	"""
	log = frappe.get_doc("UAE E-Invoice Log", log_name)
	# Scheduler runs as Administrator; Desk calls need read on the log
	if frappe.session.user != "Administrator":
		log.check_permission("read")
		_check_selected_company(log.company)
	if (
		log.reference_doctype not in ("Sales Invoice", "Purchase Invoice")
		or not log.company
		or frappe.db.get_value(log.reference_doctype, log.reference_name, "company") != log.company
	):
		raise frappe.PermissionError
	if not log.asp_document_id or log.status in ("Cancelled", "Rejected", "Accepted"):
		return None

	api = get_api()
	try:
		result = api.get_document_status(log.asp_document_id) or {}
	except Exception:
		frappe.log_error(
			title=f"UAE e-invoice status poll failed for {log.reference_name}",
			message=frappe.get_traceback(),
		)
		return None

	asp_status = result.get("status") or result.get("document_status") or result.get("documentStatus") or ""
	mapped = map_asp_status(asp_status)
	if not mapped:
		return None

	applied = apply_status_update(log.asp_document_id, mapped, response=result, expected=log)
	return mapped if applied == log.name else None


def _valid_reference(log):
	return bool(
		log.company
		and log.reference_doctype in ("Sales Invoice", "Purchase Invoice")
		and log.reference_name
		and frappe.db.get_value(log.reference_doctype, log.reference_name, "company") == log.company
	)


def apply_status_update(
	asp_document_id: str,
	asp_status: str,
	response: dict | None = None,
	*,
	verified_callback=False,
	expected=None,
) -> str | None:
	"""Resolve exactly one provider ID. Never select an arbitrary tenant on a collision."""
	if not asp_document_id:
		return None
	matches = frappe.db.get_values(
		"UAE E-Invoice Log",
		{"asp_document_id": asp_document_id},
		"name",
		limit=2,
		for_update=True,
		pluck=True,
	)
	if len(matches) != 1:
		return None
	log_name = matches[0]
	status = map_asp_status(asp_status)
	if not status:
		return None

	log = frappe.get_doc("UAE E-Invoice Log", log_name, for_update=True)
	if expected is not None and any(
		log.get(field) != expected.get(field)
		for field in ("name", "company", "reference_doctype", "reference_name", "uuid", "asp_document_id")
	):
		return None
	if not _valid_reference(log):
		return None
	if log.status == status:
		return log_name

	# A poll may complete after a terminal callback or cancellation.
	if log.status in ("Accepted", "Rejected", "Cancelled") or (
		log.status == "Submitted" and status == "Queued"
	):
		return None

	updates = {"status": status}
	if response:
		updates["response_json"] = frappe.as_json(response)
	log.db_set(updates, update_modified=False)

	if frappe.db.exists(log.reference_doctype, log.reference_name):
		frappe.db.set_value(
			log.reference_doctype,
			log.reference_name,
			"uae_e_invoice_status",
			status,
			update_modified=False,
		)

	if status == "Accepted":
		if not log.get("accepted_on"):
			log.db_set("accepted_on", now_datetime(), update_modified=False)
		if verified_callback:
			frappe.enqueue(
				"taxmate.uae_e_invoicing.utils.e_invoice._fetch_verified_callback",
				queue="short",
				enqueue_after_commit=True,
				log_name=log_name,
				company=log.company,
				document_id=asp_document_id,
				reference_doctype=log.reference_doctype,
				reference_name=log.reference_name,
			)
		else:
			_enqueue_fetch_documents(log_name)

	return log_name


@frappe.whitelist(methods=["POST"])
def fetch_asp_documents(log_name: str):
	"""Fetch signed XML + PDF from the ASP and attach to the invoice."""
	log = frappe.get_doc("UAE E-Invoice Log", log_name)
	if frappe.session.user == "Guest":
		frappe.only_for("System Manager")
	log.check_permission("read")
	_check_selected_company(log.company)
	return _fetch_documents(log)


def _fetch_verified_callback(log_name, company, document_id, reference_doctype, reference_name):
	"""A signed ASP event has no browser session. Bind the queued work to its original invoice."""
	log = frappe.get_doc("UAE E-Invoice Log", log_name, for_update=True)
	if log.status != "Accepted" or (
		log.company,
		log.asp_document_id,
		log.reference_doctype,
		log.reference_name,
	) != (company, document_id, reference_doctype, reference_name):
		raise frappe.PermissionError
	return _fetch_documents(log)


def _fetch_documents(log):
	if not _valid_reference(log):
		raise frappe.PermissionError
	if not log.asp_document_id:
		return

	api = get_api()
	reference = (log.reference_doctype, log.reference_name)

	try:
		xml_content = api.get_document_xml(log.asp_document_id)
		if xml_content:
			_archive_attachment(reference, f"{log.reference_name}-uae-e-invoice.xml", xml_content)
			_archive_attachment(
				("UAE E-Invoice Log", log.name), f"{log.reference_name}-uae-e-invoice.xml", xml_content
			)

		pdf_content = api.get_document_pdf(log.asp_document_id)
		if pdf_content:
			_archive_attachment(reference, f"{log.reference_name}-uae-e-invoice.pdf", pdf_content)
			_archive_attachment(
				("UAE E-Invoice Log", log.name), f"{log.reference_name}-uae-e-invoice.pdf", pdf_content
			)
	except Exception:
		frappe.log_error(
			title=f"UAE e-invoice document fetch failed for {log.name}",
			message=frappe.get_traceback(),
		)
		raise


@frappe.whitelist(methods=["POST"])
def bulk_generate_e_invoices(docnames: str | list, doctype: str = "Sales Invoice"):
	"""Submit e-invoices for multiple invoices from the list view."""
	if doctype not in ("Sales Invoice", "Purchase Invoice"):
		frappe.throw(_("E-invoicing is only supported for Sales Invoice and Purchase Invoice."))
	if isinstance(docnames, str):
		docnames = frappe.parse_json(docnames)
	if not isinstance(docnames, list):
		frappe.throw(_("docnames must be a list"))
	if len(docnames) > 50:
		frappe.throw(_("Bulk generate is limited to 50 documents at a time."))

	submitted, skipped, failed = [], [], []
	for docname in docnames:
		doc = frappe.get_doc(doctype, docname)
		if not frappe.has_permission(doctype, "submit", doc):
			skipped.append(docname)
			continue
		_check_selected_company(doc.company)
		if (
			doc.docstatus != 1
			or not is_e_invoice_applicable(doc)
			or doc.get("uae_e_invoice_status") in ("Submitted", "Accepted", "Queued", "Generated")
		):
			skipped.append(docname)
			continue
		try:
			log_name = generate_and_submit(doc)
			status = frappe.db.get_value("UAE E-Invoice Log", log_name, "status")
			(failed if status in ("Failed", "Rejected") else submitted).append(docname)
		except Exception:
			failed.append(docname)
			frappe.log_error(
				title=f"UAE e-invoice bulk submit failed for {docname}",
				message=frappe.get_traceback(),
			)

	return {"submitted": submitted, "skipped": skipped, "failed": failed}


def retry_authorized(log):
	"""A timeout cannot establish that the provider has no copy."""
	return bool(
		log.status == "Failed"
		and log.uuid
		and not log.asp_document_id
		and (log.absence_reference or "").strip()
	)


def process_queued(docname: str, doctype: str, context: dict | None = None):
	from taxmate.setup.channels import check_job

	if doctype not in ("Sales Invoice", "Purchase Invoice"):
		frappe.throw(_("Unsupported invoice."))
	doc = frappe.get_doc(doctype, docname, for_update=True)
	if doc.docstatus != 1 or doc.get("uae_e_invoice_status") != "Queued" or not is_e_invoice_applicable(doc):
		return
	check_job(context, doc.company)
	doc.check_permission("submit")
	return generate_and_submit(doc)


def enqueue_generate(docname: str, doctype: str = "Sales Invoice"):
	from taxmate.setup.channels import job_context

	frappe.enqueue(
		"taxmate.uae_e_invoicing.utils.e_invoice.process_queued",
		queue="short",
		docname=docname,
		doctype=doctype,
		context=job_context(frappe.db.get_value(doctype, docname, "company")),
		enqueue_after_commit=True,
	)


# ----------------------------------------------------------------------
# Internal helpers
# ----------------------------------------------------------------------


def _existing_log_uuid(doc) -> str | None:
	"""Reuse the fiscal UUID from an existing log on retry."""
	log_name = doc.get("uae_e_invoice_log")
	if not log_name:
		log_name = frappe.db.get_value(
			"UAE E-Invoice Log",
			{"reference_doctype": doc.doctype, "reference_name": doc.name},
			"name",
		)
	if not log_name:
		return None
	return frappe.db.get_value("UAE E-Invoice Log", log_name, "uuid")


def _get_or_create_log(doc, doc_uuid: str, payload_json: str):
	existing = doc.get("uae_e_invoice_log")
	if not existing:
		existing = frappe.db.get_value(
			"UAE E-Invoice Log",
			{"reference_doctype": doc.doctype, "reference_name": doc.name},
			"name",
		)
	if existing and frappe.db.exists("UAE E-Invoice Log", existing):
		log = frappe.get_doc("UAE E-Invoice Log", existing)
		if not log.uuid or log.uuid != doc_uuid or log.payload != payload_json:
			frappe.throw(_("The fiscal UUID or invoice data changed. Reconcile the original transmission."))
		updates = {"status": "Generated", "absence_reference": None}
		if not log.get("issued_on"):
			issued = _invoice_issued_on(doc)
			updates["issued_on"] = issued
			updates["sla_due"] = _transmission_due(doc, issued)
		updates["taxable_amount"] = doc.get("base_net_total") or 0
		updates["vat_amount"] = _invoice_uae_vat_amount(doc)
		log.db_set(updates, update_modified=False)
		return log

	issued = _invoice_issued_on(doc)
	log = frappe.get_doc(
		{
			"doctype": "UAE E-Invoice Log",
			"company": doc.company,
			"reference_doctype": doc.doctype,
			"reference_name": doc.name,
			"uuid": doc_uuid,
			"status": "Generated",
			"document_type_code": doc.get("uae_document_type_code") or "",
			"payload": payload_json,
			"issued_on": issued,
			"sla_due": _transmission_due(doc, issued),
			"taxable_amount": doc.get("base_net_total") or 0,
			"vat_amount": _invoice_uae_vat_amount(doc),
		}
	)
	log.insert(ignore_permissions=True)
	return log


def _set_invoice_status(doc, status: str, log_name: str):
	frappe.db.set_value(
		doc.doctype,
		doc.name,
		{
			"uae_e_invoice_status": status,
			"uae_e_invoice_log": log_name,
		},
		update_modified=False,
	)


def _fetch_queued(log_name: str, context: dict):
	from taxmate.setup.channels import check_job

	check_job(context, frappe.db.get_value("UAE E-Invoice Log", log_name, "company"))
	return fetch_asp_documents(log_name)


def _enqueue_fetch_documents(log_name: str):
	from taxmate.setup.channels import job_context

	frappe.enqueue(
		"taxmate.uae_e_invoicing.utils.e_invoice._fetch_queued",
		queue="short",
		enqueue_after_commit=True,
		context=job_context(frappe.db.get_value("UAE E-Invoice Log", log_name, "company")),
		log_name=log_name,
	)


def _archive_attachment(reference: tuple[str, str], file_name: str, content: bytes):
	doctype, name = reference
	# Frappe disambiguates changed files. Keep previous versions as evidence.
	if frappe.db.exists(
		"File",
		{
			"attached_to_doctype": doctype,
			"attached_to_name": name,
			"content_hash": get_content_hash(content),
			"is_private": 1,
		},
	):
		return
	save_file(file_name, content, doctype, name, is_private=1)


def _invoice_issued_on(doc):
	"""SLA clock starts on the invoice issue/posting date, not generate time."""
	from frappe.utils import get_datetime

	posting_date = doc.get("posting_date") if hasattr(doc, "get") else getattr(doc, "posting_date", None)
	if posting_date:
		return get_datetime(posting_date)
	return now_datetime()


def _invoice_uae_vat_amount(doc) -> float:
	"""VAT on the invoice from mapped UAE VAT accounts, else header tax."""
	from frappe.utils import flt

	fallback = flt(doc.get("base_total_taxes_and_charges"))
	if not frappe.db.exists("DocType", "UAE VAT Account"):
		return fallback
	accounts = frappe.get_all(
		"UAE VAT Account",
		filters={"parent": doc.company, "parenttype": "UAE VAT Settings"},
		pluck="account",
	)
	if not accounts:
		return fallback
	return flt(
		sum(
			flt(row.get("base_tax_amount"))
			for row in (doc.get("taxes") or [])
			if row.get("account_head") in accounts
		),
		2,
	)
