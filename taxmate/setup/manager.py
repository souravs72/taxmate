"""Manager DocPerm ceilings shared by setup and runtime permission checks."""

OPERATIONS = frozenset(
	{
		"Quotation",
		"Sales Order",
		"Delivery Note",
		"Material Request",
		"Request for Quotation",
		"Supplier Quotation",
		"Purchase Order",
		"Purchase Receipt",
		"Pick List",
		"Stock Entry",
	}
)
DRAFTS = OPERATIONS | {
	"Sales Invoice",
	"Purchase Invoice",
	"Customer",
	"Supplier",
	"Address",
	"Contact",
	"Lead",
	"Opportunity",
	"Item",
}
READABLE = DRAFTS | {
	"Account",
	"Asset",
	"Asset Category",
	"BOM",
	"Bank",
	"Batch",
	"Brand",
	"Company",
	"Cost Center",
	"Country",
	"Currency",
	"Currency Exchange",
	"Customer Group",
	"Delivery Trip",
	"Department",
	"Designation",
	"Driver",
	"Fiscal Year",
	"Installation Note",
	"Item Attribute",
	"Item Group",
	"Item Tax Template",
	"Landed Cost Voucher",
	"Mode of Payment",
	"Payment Terms Template",
	"Price List",
	"Pricing Rule",
	"Purchase Taxes and Charges Template",
	"Sales Taxes and Charges Template",
	"Serial No",
	"Shipment",
	"Stock Ledger Entry",
	"Stock Reconciliation",
	"Supplier Group",
	"Tax Category",
	"Terms and Conditions",
	"Territory",
	"UOM",
	"Vehicle",
	"Warehouse",
	"Work Order",
	"UAE ESR Filing",
	"UAE Bad Debt Relief",
	"UAE Customs Declaration",
	"UAE Capital Goods Adjustment",
}


def manager_allows(doctype: str, action: str | None) -> bool:
	if action in ("read", "select", None):
		return doctype in READABLE
	if action in ("create", "write"):
		return doctype in DRAFTS
	return action == "submit" and doctype in OPERATIONS
