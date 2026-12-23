"""Stateless validation of UAE setup answers. No automatic tax elections."""

import re
from datetime import date

COMPANY = (
	"trade_license_number",
	"uae_licence_authority",
	"date_of_establishment",
	"email",
	"tax_id",
	"taxmate_vat_filing_frequency",
	"taxmate_vat_first_period_start",
	"legal_registration_identifier_type",
	"legal_registration_identifier",
	"uae_peppol_id",
)
CT = ("ct_trn", "ct_certificate", "ct_effective_from", "ct_effective_until")
PROFILE = (
	"legal_form",
	"licence_expiry",
	"registered_address",
	"vat_status",
	"vat_start",
	"ct_status",
	"ct_period_start",
	"ct_period_end",
	"signatory",
	"authority_ref",
	"ownership",
	"invoicing",
	"provider",
	"group_status",
	"tax_zone",
)
FIELDS = COMPANY + CT + PROFILE
CHOICES = {
	"vat_status": ("Registered", "Not registered", "Pending"),
	"ct_status": ("Registered", "Not registered", "Pending"),
	"taxmate_vat_filing_frequency": ("Monthly", "Quarterly"),
	"legal_registration_identifier_type": ("TL", "EID", "PAS", "CD"),
	"ownership": ("Register maintained", "Review needed", "Not applicable"),
	"invoicing": ("Preparing", "Provider appointed", "Review needed", "Not applicable"),
	"group_status": ("Individual", "Representative", "Member"),
	"tax_zone": ("Mainland", "Free zone", "Other"),
}
DATES = (
	"date_of_establishment",
	"licence_expiry",
	"taxmate_vat_first_period_start",
	"vat_start",
	"ct_effective_from",
	"ct_effective_until",
	"ct_period_start",
	"ct_period_end",
)


def registration_valid(number: str, vat: str) -> bool:
	return bool(re.fullmatch("[0-9]{15}", number)) and number != vat


def invalid_fields(values: dict[str, str]) -> list[str]:
	bad = [key for key, options in CHOICES.items() if values.get(key) and values[key] not in options]
	for key in DATES:
		if values.get(key):
			try:
				if date.fromisoformat(values[key]).isoformat() != values[key]:
					bad.append(key)
			except ValueError:
				bad.append(key)
	for start, end in (
		("ct_effective_from", "ct_effective_until"),
		("ct_period_start", "ct_period_end"),
		("ct_effective_from", "ct_period_start"),
		("ct_period_end", "ct_effective_until"),
		("date_of_establishment", "licence_expiry"),
	):
		if values.get(start) and values.get(end) and values[end] < values[start]:
			bad.append(end)
	if values.get("tax_id") and not re.fullmatch("[0-9]{15}", values["tax_id"]):
		bad.append("tax_id")
	if values.get("ct_trn") and not registration_valid(values["ct_trn"], values.get("tax_id", "")):
		bad.append("ct_trn")
	if (
		values.get("taxmate_vat_filing_frequency") == "Quarterly"
		and values.get("taxmate_vat_first_period_start")
		and not values["taxmate_vat_first_period_start"].endswith("-01")
	):
		bad.append("taxmate_vat_first_period_start")
	return bad


def missing_fields(values: dict[str, str]) -> list[str]:
	required = [
		"legal_form",
		"tax_zone",
		"trade_license_number",
		"uae_licence_authority",
		"registered_address",
		"email",
		"vat_status",
		"ct_status",
		"signatory",
		"authority_ref",
		"ownership",
		"invoicing",
	]
	if values.get("vat_status") == "Registered":
		required.extend(["tax_id", "vat_start", "taxmate_vat_filing_frequency", "group_status"])
		if values.get("taxmate_vat_filing_frequency") == "Quarterly":
			required.append("taxmate_vat_first_period_start")
	if values.get("ct_status") == "Registered":
		required.extend(["ct_trn", "ct_certificate", "ct_effective_from", "ct_period_start", "ct_period_end"])
	if values.get("invoicing") == "Provider appointed":
		required.extend(
			[
				"provider",
				"legal_registration_identifier_type",
				"legal_registration_identifier",
				"uae_peppol_id",
			]
		)
	return [key for key in required if not values.get(key)]


def registration_covers(
	number: str,
	vat: str,
	certificate: str | None,
	effective: date | None,
	until: date | None,
	start: date,
	end: date,
) -> bool:
	return bool(
		registration_valid(number, vat)
		and certificate
		and certificate.strip()
		and effective
		and effective <= start <= end
		and (not until or end <= until)
	)
