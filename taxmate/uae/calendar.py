"""Federal working days. Public holidays are supplied by the site's UAE calendar."""

from datetime import date, timedelta


def working_date(start: date, business_days: int, holidays: set[date]) -> date:
	while business_days > 0 or start.weekday() >= 5 or start in holidays:
		start += timedelta(days=1)
		if business_days > 0 and start.weekday() < 5 and start not in holidays:
			business_days -= 1
	return start
