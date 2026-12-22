"""UAE CT eligibility and period arithmetic. No database or session dependencies."""

import calendar
import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from taxmate.uae_corporate_tax.constants import SBR_LAST_PERIOD_END


def nine_months_after(end: date) -> date:
	year, month = divmod(end.month - 1 + 9, 12)
	last = calendar.monthrange(end.year + year, month + 1)[1]
	day = last if end.day == calendar.monthrange(end.year, end.month)[1] else min(last, end.day)
	return date(end.year + year, month + 1, day)


def valid_ct_number(number: str, vat_number: str | None) -> bool:
	return bool(re.fullmatch(r"1[0-9]{14}", number)) and number != vat_number and not number.endswith("03")


def relief_period(start: date, end: date) -> bool:
	return date(2023, 6, 1) <= start <= end <= date.fromisoformat(SBR_LAST_PERIOD_END)


def money(value) -> float:
	return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def income_after_losses(taxable: float, claimed: float) -> float:
	if not 0 <= claimed <= max(0, taxable) * 0.75:
		raise ValueError("Loss relief exceeds 75% of positive taxable income.")
	return money(Decimal(str(taxable)) - Decimal(str(claimed)))


def net_due(tax: float, credit: float) -> float:
	if not 0 <= credit <= tax:
		raise ValueError("The credit must be between zero and tax due.")
	return money(Decimal(str(tax)) - Decimal(str(credit)))


def requires_top_up_review(start: date, multinational: bool, qualifying_years: int) -> bool:
	if not 0 <= qualifying_years <= 4:
		raise ValueError("Check the four preceding fiscal years.")
	return multinational and start >= date(2025, 1, 1) and qualifying_years >= 2
