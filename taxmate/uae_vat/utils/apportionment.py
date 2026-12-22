"""Annual residual input tax adjustment for a normal twelve-month VAT year."""

from decimal import ROUND_HALF_UP, Decimal


def annual_adjustment(eligible, ineligible, residual, previously_claimed, actual_use):
	"""Standard method, with the Article 55 actual-use threshold applied after wash-up."""
	eligible, ineligible, residual, previous, actual = (
		Decimal(str(v or 0)) for v in (eligible, ineligible, residual, previously_claimed, actual_use)
	)
	if (
		min(eligible, ineligible, residual, previous, actual) < 0
		or max(previous, actual) > residual
		or eligible + ineligible <= 0
	):
		raise ValueError("Review the annual residual VAT schedule.")
	percent = (100 * eligible / (eligible + ineligible)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
	standard = (residual * percent / 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
	target = actual if abs(actual - standard) > 250000 else standard
	return float(target - previous)
