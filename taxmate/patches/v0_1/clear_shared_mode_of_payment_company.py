"""Clear custom_company on Mode of Payment rows shared by multiple companies.

``assign_master_company`` previously tagged a Mode of Payment when it had a
single account row and never cleared ``custom_company`` when more companies
were added, locking other companies out of shared modes such as ``Cash``.
"""

from __future__ import annotations

import frappe


def execute() -> None:
	if not frappe.db.exists("DocType", "Mode of Payment"):
		return
	if not frappe.get_meta("Mode of Payment").has_field("custom_company"):
		return

	shared = frappe.db.sql(
		"""
		SELECT parent
		FROM `tabMode of Payment Account`
		WHERE parenttype = 'Mode of Payment' AND IFNULL(company, '') != ''
		GROUP BY parent
		HAVING COUNT(DISTINCT company) > 1
		""",
		pluck=True,
	)
	for name in shared:
		if frappe.db.get_value("Mode of Payment", name, "custom_company"):
			frappe.db.set_value("Mode of Payment", name, "custom_company", None, update_modified=False)
