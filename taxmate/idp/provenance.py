# Copyright (c) 2026, Ascra Technologies and contributors
# For license information, please see license.txt

"""Record which Scan figures were derived, not read off the page.

Pure helpers, no Frappe I/O. The review panel turns each reason into a
warning and keeps submit off, so a clerk never mistakes a computed line for
one the document printed.
"""

from __future__ import annotations

from typing import Any

ITEMS_FROM_TOTAL = "items_from_total"
VAT_SPLIT = "vat_split"
PAGES_TRUNCATED = "pages_truncated"

_DERIVED_KEY = "derived"


def _number(value: Any) -> float | None:
	if value is None or value == "":
		return None
	try:
		return float(str(value).replace(",", "").strip())
	except (TypeError, ValueError):
		return None


def line_from_total(label: str, total: Any, qty: Any = 1) -> dict[str, Any]:
	"""One service line that carries the document total. qty x rate == amount."""
	amount = _number(total) or 0.0
	units = _number(qty) or 1.0
	if units <= 0:
		units = 1.0
	if units == int(units):
		units = int(units)
	rate = round(amount / units, 2) if units else amount
	return {
		"item_name": label,
		"description": label,
		"qty": units,
		"quantity": units,
		"rate": rate,
		"unit_price": rate,
		"amount": amount,
		"uom": "Nos",
	}


def mark_derived(data: dict[str, Any], field: str, reason: str) -> None:
	"""Record that *field* on extracted_data was computed for *reason*. Idempotent."""
	rows = data.get(_DERIVED_KEY)
	if not isinstance(rows, list):
		rows = []
	if not any(isinstance(r, dict) and r.get("field") == field and r.get("reason") == reason for r in rows):
		rows = [*rows, {"field": field, "reason": reason}]
	data[_DERIVED_KEY] = rows


def derived_reasons(data: dict[str, Any] | None) -> list[str]:
	"""Distinct reasons, in the order they were recorded."""
	out: list[str] = []
	for row in (data or {}).get(_DERIVED_KEY) or []:
		reason = row.get("reason") if isinstance(row, dict) else None
		if reason and reason not in out:
			out.append(str(reason))
	return out


def derived_fields(data: dict[str, Any] | None) -> set[str]:
	return {
		str(row.get("field"))
		for row in (data or {}).get(_DERIVED_KEY) or []
		if isinstance(row, dict) and row.get("field")
	}


def mark_truncated_pages(extracted: dict[str, Any]) -> None:
	"""The reader skipped pages, so lines on them are missing from the draft."""
	data = extracted.get("extracted_data")
	if not isinstance(data, dict):
		return
	read = _number(extracted.get("pages_read"))
	total = _number(extracted.get("page_count"))
	if read is not None and total is not None and read < total:
		mark_derived(data, "items", PAGES_TRUNCATED)
