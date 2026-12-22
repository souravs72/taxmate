"""Match ERPNext payment evidence with the checkout the server issued."""

from decimal import Decimal, InvalidOperation


def settled(pending, invoice, request, operator):
	if not pending or not operator:
		return False
	try:
		total = Decimal(str(pending["amount"]))
		if not total.is_finite() or total <= 0 or Decimal(str(invoice["outstanding_amount"])) != 0:
			return False
		return (
			invoice["docstatus"] == request["docstatus"] == 1
			and invoice["status"] == "Paid"
			and invoice["company"] == request["company"] == pending["operator"] == operator
			and invoice["custom_taxmate_company"] == pending["company"] != operator
			and invoice["name"] == request["reference_name"] == pending["invoice"]
			and request["reference_doctype"] == "Sales Invoice"
			and request["name"] == pending["request"]
			and request["payment_gateway_account"] == pending["gateway"]
			and invoice["customer"] == request["party"] == pending["customer"]
			and invoice["currency"] == request["currency"] == pending["currency"] == "AED"
			and Decimal(str(invoice["grand_total"])) == Decimal(str(request["grand_total"])) == total
			and invoice["custom_taxmate_plan"] == pending["plan"]
			and invoice["custom_taxmate_billing_cycle"] == pending["cycle"]
		)
	except InvalidOperation, KeyError, TypeError:
		return False
