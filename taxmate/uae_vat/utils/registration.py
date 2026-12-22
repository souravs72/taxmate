"""UAE VAT registration screening on reconciled, non-overlapping AED amounts."""

from decimal import Decimal


def window(values: dict, prefix: str) -> tuple[Decimal, Decimal]:
	amounts = [
		Decimal(str(values.get(f"{prefix}_{key}") or 0))
		for key in ("standard", "zero", "imports", "expenses")
	]
	if any(not amount.is_finite() or amount < 0 for amount in amounts):
		raise ValueError("Enter non-negative AED amounts.")
	return sum(amounts[:3], Decimal(0)), amounts[3]


def screen(values: dict) -> dict:
	past, expenses = window(values, "past")
	forecast, future_expenses = window(values, "forecast")
	if values.get("residency") == "Non-resident":
		liable = any(values.get("past_" + k) for k in ("standard", "zero")) and not values.get("other_liable")
		result = "Mandatory registration review" if liable else "Review non-resident obligations"
	elif values.get("registered"):
		result = "Review deregistration conditions" if past < 187500 else "Monitor registered business"
	elif max(past, forecast) > 375000:
		result = "Mandatory registration review"
	elif max(past, forecast, expenses, future_expenses) > 187500:
		result = "Voluntary registration review"
	else:
		result = "Below resident thresholds"
	return dict(past_total=float(past), forecast_total=float(forecast), result=result)
