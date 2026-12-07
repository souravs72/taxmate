# Copyright (c) 2026, Ascra Technologies and contributors
# For license information, please see license.txt

"""Did the draft add VAT on top of prices that already include it?

Pure, no I/O. Callers: taxmate.api.idp_desk._reconcile_printed_totals, tests.

Retail slips print VAT-inclusive prices. When the read could not split the
printed VAT, the lines carry gross prices and the tax template adds 5% again:
the draft total overshoots what the customer paid. ERPNext models this with
"Is this Tax included in Basic Rate?" (included_in_print_rate) on the tax row.
"""

from __future__ import annotations

# Fils rounding across lines and the tax row.
TOLERANCE = 0.05
# Smallest VAT a slip can print: one fils. Below it the slip prints no VAT.
VAT_FLOOR = 0.005

KEEP = "keep"
INCLUSIVE = "inclusive"


def vat_decision(
	*, line_total: float, draft_grand: float, printed_grand: float, printed_vat: float = 0.0
) -> str:
	"""INCLUSIVE when lines already sum to the printed total, tax pushed the draft
	past it, and the slip itself prints VAT.

	A slip that prints no VAT (an unregistered shop, a zero-rated or exempt
	supply) stays KEEP: backing 5% out of it would claim input VAT never charged.
	"""
	if printed_grand <= 0 or line_total <= 0 or printed_vat < VAT_FLOOR:
		return KEEP
	# On a small slip the whole VAT can be under 0.05; keep the slack below half of it.
	slack = min(TOLERANCE, printed_vat / 2)
	if abs(draft_grand - printed_grand) <= slack:
		return KEEP
	if abs(draft_grand - line_total) <= slack:
		# No tax on the draft, nothing was added twice.
		return KEEP
	if abs(line_total - printed_grand) <= slack and draft_grand > printed_grand:
		return INCLUSIVE
	return KEEP


# Tax rows ERPNext lets include in the print rate.
INCLUSIVE_CHARGE_TYPES = frozenset({"On Net Total", "On Previous Row Amount", "On Previous Row Total"})


def can_be_inclusive(rows: list[dict]) -> bool:
	"""ERPNext validate_inclusive_tax: only Add rows on net or previous-row amounts,
	never Valuation-only charges."""
	if not rows:
		return False
	for row in rows:
		if row.get("charge_type") not in INCLUSIVE_CHARGE_TYPES:
			return False
		if row.get("category") == "Valuation" or row.get("add_deduct_tax") == "Deduct":
			return False
	return True


def vat_matches(*, draft_vat: float, printed_vat: float) -> bool:
	"""The VAT the draft backs out equals the VAT printed on the slip."""
	return printed_vat > 0 and abs(draft_vat - printed_vat) <= TOLERANCE


# Rates a slip's VAT is snapped to when rounding leaves it a few hundredths off.
STANDARD_RATES = (5.0,)
RATE_SNAP = 0.25


def implied_rate(*, gross_total: float, vat: float) -> float | None:
	"""The VAT rate in prices that include it: vat / (gross - vat), in percent.

	A slip shows 6.50 paid with 0.31 VAT: 0.31 / 6.19 is 5.008%, which is 5%.
	None when the figures do not describe a standard rate.
	"""
	if gross_total <= 0 or vat <= 0 or vat >= gross_total:
		return None
	rate = vat / (gross_total - vat) * 100
	for standard in STANDARD_RATES:
		# On small slips fils rounding moves the ratio far from 5%: 0.02 on 0.50
		# is 4.2%. The printed VAT is what 5% of the gross rounds to, so test that.
		backed_out = gross_total * standard / (100 + standard)
		if abs(rate - standard) <= RATE_SNAP or abs(backed_out - vat) <= 0.01:
			return standard
	# UAE VAT is 5% or nothing: any other ratio is a misread, left visible for review.
	return None
