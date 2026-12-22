"""Supported UAE CT cases with a separately reconciled ledger."""

import calendar
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

NATURAL = "Resident natural person"
PE = "Non-resident juridical person - UAE PE"
PROPERTY = "Non-resident juridical person - UAE property nexus"


def check_scope(scope, start, end, revenue, review, sbr, qfzp):
	if scope in (None, "", "Resident"):
		return
	if scope not in (NATURAL, PE, PROPERTY):
		raise ValueError("Select a supported taxpayer classification after specialist review.")
	if not review.get("scope_confirmed") or not (review.get("scope_reference") or "").strip():
		raise ValueError(
			"Confirm the separate UAE tax ledger and reference the reviewed attribution schedule."
		)
	if qfzp or (sbr and scope != NATURAL):
		raise ValueError("This election is unavailable under the selected specialist classification.")
	if scope == NATURAL:
		if start.year < 2024 or start != date(start.year, 1, 1) or end != date(start.year, 12, 31):
			raise ValueError("Use the complete calendar year for a natural person, starting with 2024.")
		turnover = review.get("business_turnover")
		if not turnover or Decimal(str(turnover)) != Decimal(str(revenue)):
			raise ValueError(
				"Reconcile all business turnover to the separate ledger before using this calculation."
			)
		if revenue <= 1_000_000:
			raise ValueError(
				"Business turnover does not exceed AED 1 million. Review registration and filing obligations separately."
			)


def interest_addback(start, end, expenditure, adjusted_ebitda):
	"""Current-period net interest only. Prior balances need a vintage schedule."""
	next_year = start.replace(
		year=start.year + 1, day=min(start.day, calendar.monthrange(start.year + 1, start.month)[1])
	)
	if end + timedelta(days=1) != next_year or start.day != 1:
		raise ValueError("Use a specialist prorated interest schedule outside a full 12-month period.")
	net, ebitda = Decimal(str(expenditure)), Decimal(str(adjusted_ebitda))
	if not net.is_finite() or not ebitda.is_finite() or net < 0:
		raise ValueError("Check net interest expenditure and adjusted EBITDA.")
	cap = max(Decimal("12000000"), ebitda * Decimal("0.30"))
	return float(max(Decimal(0), net - cap).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
