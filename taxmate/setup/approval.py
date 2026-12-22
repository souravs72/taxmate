"""Manager delegation by operation, in company currency."""

from decimal import Decimal, InvalidOperation

SALES = {"Quotation", "Sales Order", "Delivery Note"}
PURCHASES = {"Supplier Quotation", "Purchase Order", "Purchase Receipt", "Request for Quotation"}
CATEGORIES = ("sales", "purchases", "stock")


def amount(value):
	try:
		n = Decimal(str(value))
	except InvalidOperation:
		return None
	return n if n.is_finite() and abs(n) < Decimal("1e14") else None


def limit_value(value):
	n = amount(value)
	if n is None or n < 0 or n != n.quantize(Decimal("0.01")):
		raise ValueError
	return str(n)


def delegated(doctype, values, limits):
	category = "sales" if doctype in SALES else "purchases" if doctype in PURCHASES else "stock"
	limit = amount(limits.get(category))
	if not limit or limit < 0:
		return False
	keys = (
		("total_incoming_value", "total_outgoing_value")
		if doctype == "Stock Entry"
		else ("base_grand_total",)
	)
	totals = [amount(values.get(k)) for k in keys]
	if any(n is None for n in totals):
		return False
	return 0 < max(abs(n) for n in totals) <= limit
