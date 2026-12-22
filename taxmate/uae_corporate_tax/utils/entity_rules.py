"""Annual UAE CT entity checks. All monetary inputs are in AED."""

from datetime import date
from decimal import Decimal, InvalidOperation

PARENT = "Tax group parent"
MEMBER = "Tax group subsidiary"
EXEMPT = "Exempt person - annual declaration"
QIF = "Qualifying investment fund"
REIT = "Real estate investment trust"
QLP = "Qualifying limited partnership"
FUND_TYPES = (QIF, REIT, QLP)
PUBLIC = "Qualifying public benefit entity"
PENSION = "Pension or social security fund"
OWNED = "Wholly owned exempt subsidiary"


def number(raw):
	try:
		value = Decimal(str(raw))
	except InvalidOperation as exc:
		raise ValueError("Enter a valid amount or percentage.") from exc
	if not value.is_finite():
		raise ValueError("Use finite amounts and percentages.")
	return value


def percentage(value):
	pct = number(value)
	if not 0 <= pct <= 100:
		raise ValueError("A percentage must be between zero and 100.")
	return pct


def ownership(values):
	if any(percentage(values.get(k)) < 95 for k in ("capital_pct", "vote_pct", "profit_pct", "asset_pct")):
		raise ValueError(
			"Each group ownership, voting, profit and net asset right must be at least 95% throughout the period."
		)


def aggregate(ledgers, schedule):
	if len(ledgers) < 2 or len(ledgers) != schedule.get("group_count"):
		raise ValueError("Reconcile the parent and every subsidiary to the approved group size.")
	totals = {}
	for key in ("revenue", "expenses"):
		gross = sum(number(row[key]) for row in ledgers)
		net = gross - number(schedule.get("eliminate_" + key))
		if net != number(schedule.get("audited_" + key)):
			raise ValueError(
				"Reconcile group revenue and expenses after eliminations to the audited statements."
			)
		totals[key] = net
	totals["accounting_profit"] = totals["revenue"] - totals["expenses"]
	return {k: float(v) for k, v in totals.items()}


def exemption_checks(data, start, listing=None):
	"""Conservative evidence checks, never a determination of legal status."""
	kind = data.get("category")
	if kind not in (*FUND_TYPES, PUBLIC, PENSION, OWNED):
		raise ValueError("Select a supported annual declaration category.")
	if not data.get("ongoing") or not (data.get("legal_reference") or "").strip():
		raise ValueError(
			"Confirm continued eligibility and provide the applicable listing or exemption approval."
		)
	if kind == PUBLIC and not data.get("listed_benefit"):
		raise ValueError("Verify the effective Cabinet listing and public benefit restrictions.")
	if kind == PENSION and not data.get("pension_conditions"):
		raise ValueError("Verify pension or social security fund conditions and oversight.")
	if kind == OWNED and not data.get("wholly_owned"):
		raise ValueError(
			"Verify the eligible exempt owner, complete ownership, control and permitted activities."
		)
	if kind not in FUND_TYPES:
		return
	if start < date(2025, 1, 1):
		raise ValueError("Use a historical fund assessment for periods beginning before 2025.")
	if not data.get("investor_data") or not data.get("fund_conditions"):
		raise ValueError("Review the fund requirements and provide the investor tax schedules.")
	if kind in (QIF, QLP):
		total = number(data.get("fund_revenue"))
		other = number(data.get("ancillary_revenue"))
		if total <= 0 or not 0 <= other <= total * Decimal("0.05"):
			raise ValueError("Verify positive fund revenue and ancillary activities within the 5% limit.")
		if kind == QIF and not data.get("independent_management"):
			raise ValueError("Investors must not control daily management.")
		if kind == QLP and not data.get("partnership_conditions"):
			raise ValueError(
				"Verify partnership status, purpose and absence of income from UAE immovable property."
			)
	if kind == REIT:
		if number(data.get("property_value")) <= 100_000_000 or percentage(data.get("rental_pct")) < 70:
			raise ValueError(
				"Check property value excluding land above AED 100 million and rental assets of at least 70%."
			)
		if not data.get("institutional"):
			minimum = 10 if listing and date(2025, 5, 1) <= listing <= date(2025, 5, 31) else 20
			if not listing or percentage(data.get("float_pct")) < minimum or not data.get("float_verified"):
				raise ValueError(
					"Verify the recognised exchange, eligible public float and absence of prohibited purchases."
				)


def investor_adjustment(review, start):
	"""One stable holding. The fund supplies the investor's prorated amounts, not fund-wide totals."""
	from decimal import ROUND_HALF_UP

	kind = review.get("fund_kind")
	if (
		kind not in FUND_TYPES
		or start < date(2025, 1, 1)
		or not review.get("fund_checked")
		or not (review.get("fund_statement") or "").strip()
	):
		raise ValueError("Check the exempt fund statement, period and investor eligibility.")
	distribution = number(review.get("fund_distribution"))
	if distribution < 0:
		raise ValueError("Enter non-negative profit distributions included in book income.")
	net_basis = kind == QLP
	property_basis = kind == REIT
	if kind == QIF:
		count = number(review.get("fund_investors"))
		if count < 1 or count != int(count):
			raise ValueError("Enter the number of fund investors.")
		rights = percentage(review.get("fund_rights"))
		net_basis = bool(review.get("fund_influence")) or rights >= (30 if count < 10 else 50)
		property_basis = not net_basis and percentage(review.get("fund_property_pct")) > 10
	net = number(review.get("fund_net"))
	rent = number(review.get("fund_property_income"))
	if (not net_basis and net) or (not property_basis and rent):
		raise ValueError(
			"Use only the applicable prorated amount from the investor schedule. Clear the other income fields."
		)
	included = net if net_basis else rent * Decimal("0.80")
	return float((included - distribution).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
