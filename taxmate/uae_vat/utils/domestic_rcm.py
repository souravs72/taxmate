"""Domestic reverse charge decisions 91/2023, 127/2024 and 153/2025."""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal

SECTORS = {
	"ELECTRONIC_DEVICES": (date(2023, 10, 30), "Manufacture electronic devices"),
	"GOLD_AND_DIAMONDS": (date(2025, 2, 26), "Manufacture qualifying precious goods"),
	"PRECIOUS_METALS_AND_STONES": (date(2025, 2, 26), "Manufacture qualifying precious goods"),
	"METAL_SCRAP": (date(2026, 1, 14), "Processing scrap"),
}


def check_domestic_supply(sector, purpose, supply, declared, verified, posting, net, charged, purchase):
	effective, allowed = SECTORS[sector]
	if supply < effective or supply > posting:
		raise ValueError(
			"Check the supply date and effective legislation. Older supplies need separate review."
		)
	if purpose not in ("Resale", allowed):
		raise ValueError("The declared recipient purpose does not qualify for this reverse charge sector.")
	if not declared or not verified or max(declared, verified) >= supply:
		raise ValueError("Both declarations and the registration check must precede the date of supply.")
	base = Decimal(str(net))
	expected = (
		(base * Decimal("0.05")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if purchase else Decimal(0)
	)
	if base <= 0 or Decimal(str(charged)) != expected:
		raise ValueError(
			"Check the net supply and VAT accounts. The seller charges no VAT and the buyer self-accounts for 5%."
		)
