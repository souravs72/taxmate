"""UAE readiness checklist for Desk (TaxMate-owned)."""

from __future__ import annotations

import frappe
from frappe import _

from taxmate.uae.constants import UAE_COUNTRY, UAE_TAX_PRINT_FORMATS
from taxmate.uae.setup import company_has_uae_tax_templates
from taxmate.uae.validation import is_valid_uae_trn, setting_enabled


@frappe.whitelist(methods=["GET", "POST"])
def get_uae_readiness_checklist(company: str, include_vat_period: bool = False) -> dict:
	"""Return a checklist of UAE VAT readiness items for a company."""
	if not company:
		frappe.throw(_("Company is required"))

	if include_vat_period:
		from taxmate.api.resource import assert_company_read

		assert_company_read(company)
	if not frappe.has_permission("Company", "read", company):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	country = frappe.db.get_value("Company", company, "country")
	if country != UAE_COUNTRY:
		return {
			"applicable": False,
			"company": company,
			"country": country,
			"items": [],
			"ready": True,
			"message": _("UAE readiness checks apply only when Company country is {0}.").format(UAE_COUNTRY),
		}

	tax_id = frappe.db.get_value("Company", company, "tax_id")
	items = [
		_item(
			"trn",
			_("Company Tax ID (TRN)"),
			bool(tax_id) and is_valid_uae_trn(tax_id),
			_("Set a 15-digit Tax Registration Number on the Company."),
			"/app/company/" + company,
		),
		_item(
			"tax_templates",
			_("UAE VAT tax templates"),
			company_has_uae_tax_templates(company),
			_("Expected templates: UAE VAT 5%, Zero, and Exempted for this company."),
			"/app/sales-taxes-and-charges-template",
		),
		_item(
			"vat_settings",
			_("UAE VAT Settings"),
			_has_vat_settings_with_accounts(company),
			_("Create UAE VAT Settings and link VAT accounts for this company."),
			"/app/uae-vat-settings",
		),
		_item(
			"address_emirate",
			_("Company address with Emirate"),
			_has_company_address_with_emirate(company),
			_("Add a company address and set the Emirate (Place of Supply)."),
			"/app/address",
		),
		_item(
			"print_formats",
			_("Tax invoice print formats enabled"),
			_print_formats_enabled(),
			_("Enable Simplified Tax Invoice / Detailed Tax Invoice print formats."),
			"/app/print-format",
		),
		_item(
			"trade_license",
			_("Trade License Number"),
			_has_company_field(company, "trade_license_number"),
			_("Set Trade License Number on the Company (required for e-invoicing)."),
			"/app/company/" + company,
		),
		_item(
			"legal_id",
			_("Legal Registration Identifier"),
			_has_company_field(company, "legal_registration_identifier"),
			_("Set Legal Registration Identifier (CRN / OTH) on the Company for e-invoicing."),
			"/app/company/" + company,
		),
		_item(
			"peppol_id",
			_("Peppol Participant ID"),
			_has_company_field(company, "uae_peppol_id"),
			_("Set the company's Peppol Participant ID (IBT-034) for e-invoice exchange."),
			"/app/company/" + company,
		),
		_item(
			"e_invoice_enabled",
			_("UAE E-Invoicing enabled"),
			_has_company_field(company, "uae_e_invoice_enabled"),
			_("Enable UAE E-Invoicing on the Company when ready to generate PINT-AE documents."),
			"/app/company/" + company,
		),
		_item(
			"uae_tax_settings",
			_("UAE Tax Settings configured"),
			_has_uae_tax_settings(),
			_("Configure ASP provider / sandbox in UAE Tax Settings."),
			"/app/uae-tax-settings",
		),
	]

	if _has_company_field(company, "uae_non_vat_tin"):
		from taxmate.uae_e_invoicing.utils.transaction_data import valid_seller_tin

		tin = frappe.db.get_value("Company", company, "uae_non_vat_tin").strip()
		if not tax_id:
			items = [
				i for i in items if i["key"] not in {"trn", "tax_templates", "vat_settings", "print_formats"}
			]
		items.insert(
			0,
			_item(
				"seller_tin",
				_("Non-VAT seller TIN"),
				not tax_id
				and valid_seller_tin(tin)
				and tin == frappe.db.get_value("Company", company, "uae_peppol_id"),
				_("Use a matching 10-digit TIN and Peppol endpoint only when not registered for VAT."),
				"/app/company/" + company,
			),
		)
	ready = all(i["ok"] for i in items)
	return {
		"applicable": True,
		"vat_period": _suggested_period(company) if include_vat_period else None,
		"company": company,
		"country": country,
		"items": items,
		"ready": ready,
		"message": _("UAE setup is complete.")
		if ready
		else _("Complete the remaining UAE setup items below."),
		# Informational only — does not affect `ready` above. A company can be
		# fully VAT-ready today and still not yet be in scope for e-invoicing;
		# this just tells them which cohort/deadlines apply when they are.
		"e_invoice_mandate": _e_invoice_mandate_status(company),
	}


def _suggested_period(company: str) -> dict | None:
	"""Use the same schedule as the CA dashboard. An unset schedule needs manual dates."""
	from frappe.utils import getdate, today

	from taxmate.utils.client_status import current_vat_period

	frequency, first = frappe.db.get_value(
		"Company", company, ["taxmate_vat_filing_frequency", "taxmate_vat_first_period_start"]
	)
	period = current_vat_period(frequency, getdate(first) if first else None, getdate(today()))
	if period is None:
		return None
	return {"start": str(period.start), "end": str(period.end)}


def _e_invoice_mandate_status(company: str) -> dict | None:
	"""Best-effort e-invoicing mandate cohort/dates; never blocks the checklist."""
	try:
		from taxmate.uae_e_invoicing.utils.mandate import mandate_status

		return mandate_status(company)
	except Exception:
		frappe.log_error(title="TaxMate e-invoice mandate status lookup failed")
		return None


def _item(key: str, label: str, ok: bool, help_text: str, route: str) -> dict:
	return {
		"key": key,
		"label": label,
		"ok": ok,
		"help": help_text,
		"route": route,
	}


def _has_vat_settings_with_accounts(company: str) -> bool:
	if not frappe.db.exists("UAE VAT Settings", company):
		return False
	return bool(frappe.db.exists("UAE VAT Account", {"parent": company, "parenttype": "UAE VAT Settings"}))


def _has_company_address_with_emirate(company: str) -> bool:
	addresses = frappe.get_all(
		"Dynamic Link",
		filters={
			"link_doctype": "Company",
			"link_name": company,
			"parenttype": "Address",
		},
		pluck="parent",
	)
	if not addresses:
		return False

	for address_name in addresses:
		emirate = frappe.db.get_value("Address", address_name, "emirate")
		if emirate:
			return True
	return False


def _print_formats_enabled() -> bool:
	"""Ready when at least one FTA tax-invoice print format is enabled."""
	for name in UAE_TAX_PRINT_FORMATS:
		if not frappe.db.exists("Print Format", name):
			continue
		if not frappe.db.get_value("Print Format", name, "disabled"):
			return True
	return False


def enforce_e_invoice_readiness(company: str) -> None:
	"""Block e-invoice submit when TaxMate Settings requires a complete checklist."""
	if not setting_enabled("block_e_invoice_until_ready", default=1):
		return
	checklist = get_uae_readiness_checklist(company)
	if checklist.get("applicable") and not checklist.get("ready"):
		missing = ", ".join(i.get("label") for i in checklist.get("items") or [] if not i.get("ok"))
		frappe.throw(
			_("UAE e-invoicing is blocked until company readiness is complete: {0}").format(
				missing or _("see Company readiness checklist")
			),
			title=_("Company Not Ready"),
		)


def _has_company_field(company: str, fieldname: str) -> bool:
	if not frappe.db.has_column("Company", fieldname):
		return False
	return bool(frappe.db.get_value("Company", company, fieldname))


def _has_uae_tax_settings() -> bool:
	if not frappe.db.exists("DocType", "UAE Tax Settings"):
		return False
	settings = frappe.get_single("UAE Tax Settings")
	return bool(settings.asp_provider)
