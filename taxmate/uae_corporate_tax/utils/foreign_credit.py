"""FTA CTGFSI1 section 8.3. Values are AED for the current tax period."""

from decimal import ROUND_HALF_UP, Decimal, InvalidOperation


def amount(value):
	try:
		number = Decimal(str(value))
		if number.is_finite() and number == number.quantize(Decimal("0.01")):
			return number
	except InvalidOperation:
		pass
	raise ValueError("Use finite AED amounts with at most two decimal places.")


def foreign_credits(rows, taxable_income, gross_tax, claimed):
	base, tax = amount(taxable_income), amount(gross_tax)
	limits = []
	seen = set()
	paid_total = credit_total = Decimal(0)
	for row in rows:
		source = (row.get("income_source") or "").strip().casefold()
		if not source or source in seen or not (row.get("evidence") or "").strip():
			raise ValueError("Identify each foreign income source once and include its evidence reference.")
		seen.add(source)
		net, paid, credit = (amount(row.get(k)) for k in ("net_income", "paid", "claimed"))
		if net <= 0 or paid < 0 or credit < 0:
			raise ValueError("Use positive taxable net income and non-negative tax and credit amounts.")
		share = tax * net / base if base > 0 else Decimal(0)
		limit = min(paid, tax, share.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
		if credit > limit:
			raise ValueError("A foreign credit exceeds the tax paid or UAE tax attributable to its source.")
		paid_total += paid
		credit_total += credit
		limits.append(float(limit))
	if credit_total != amount(claimed) or credit_total > tax:
		raise ValueError("Reconcile the credit claimed with individual sources and total UAE tax due.")
	return float(paid_total), limits
