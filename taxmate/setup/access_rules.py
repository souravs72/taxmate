"""Company role ceilings. Native permissions must also allow the action."""

# These site-wide tables contain no tenant link. Only reference data can be shared.
REFERENCE = frozenset(
	{
		"Country",
		"Currency",
		"Currency Exchange",
		"Fiscal Year",
		"UOM",
		"Item Attribute",
		"Employment Type",
		"Leave Type",
		"Designation",
		"Employee Grade",
		"WPS Agent",
		"WPS File Format",
	}
)
UNSCOPED = frozenset(
	{
		"IDP Extraction Correction",
		"IDP Message",
		"IDP Tool Call Log",
		"Item Price",
		"Branch",
		"Location",
		"Holiday List",
		"Letter Head",
		"Accounting Dimension",
		"Salary Component",
		"ToDo",
	}
)
STAFF = ("manager", "clerk", "viewer")
PROVIDER_ONLY = frozenset(
	{
		"Accounts Settings",
		"Selling Settings",
		"Buying Settings",
		"IDP Extraction Template",
		"IDP Plugin Configuration",
		"IDP Prompt Library",
		"IDP Prompt Template",
		"IDP Settings",
		"IDP Skill",
		"IDP Tool Configuration",
		"UAE Tax Settings",
		"TaxMate Settings",
		"TaxMate Access Event",
		"UAE Compliance Settings",
		"UAE Excise Settings",
	}
)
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
SENSITIVE = frozenset(
	{
		"Salary Slip",
		"Employee",
		"Employee Advance",
		"Salary Structure",
		"Salary Component",
		"Additional Salary",
		"UAE FTA Audit Pack",
		"UAE E-Invoice Log",
		"UAE Late Filing Notice",
		"UAE Related Party",
		"UAE Excise Filing Log",
		"Payroll Entry",
		"Salary Structure Assignment",
		"Bank Account",
		"Bank Transaction",
		"UAE UBO Register",
		"UAE Shareholder Register",
		"UAE CT Settings",
		"UAE CT Filing Log",
		"UAE CT Exemption Review",
		"UAE VAT 201 Filing Log",
		"TaxMate Company Subscription",
	}
)


def permits(role, doctype, action, submitted=False):
	if role == "conflict" or doctype in PROVIDER_ONLY or doctype in UNSCOPED:
		return False
	if doctype in REFERENCE and action not in ("read", "select", "report", None):
		return False
	if role in ("owner", "accountant"):
		return True
	if role not in STAFF:
		return False
	if doctype in SENSITIVE or (doctype or "").startswith(("WPS ", "UAE WPS ", "UAE CT ", "UAE VAT ")):
		return False
	if action in ("read", "select", "report", None):
		return True
	if role == "viewer" or submitted:
		return False
	if action == "submit":
		return role == "manager" and doctype in OPERATIONS
	if action in ("create", "write"):
		return doctype in OPERATIONS or doctype in (
			"Sales Invoice",
			"Purchase Invoice",
			"Customer",
			"Supplier",
			"Address",
			"Contact",
			"Lead",
			"Opportunity",
			"Item",
		)
	return False
