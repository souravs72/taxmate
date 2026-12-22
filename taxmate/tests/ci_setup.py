"""Provision the disposable GitHub Actions site with normal ERPNext setup data."""

import os

import frappe
from frappe.desk.page.setup_wizard.setup_wizard import setup_complete
from frappe.utils import today


def provision():
	if not os.environ.get("CI") or not frappe.conf.allow_tests or frappe.db.count("Company"):
		raise RuntimeError("CI setup requires an empty test site")
	from taxmate.patches.v0_1.seed_billing_plans_and_trials import _seed_plans

	year = today()[:4]
	result = setup_complete(
		dict(
			language="English",
			country="United Arab Emirates",
			timezone="Asia/Dubai",
			currency="AED",
			company_name="TaxMate Test LLC",
			company_abbr="TMTC",
			chart_of_accounts="Standard",
			fy_start_date=f"{year}-01-01",
			fy_end_date=f"{year}-12-31",
			full_name="Test Admin",
			email="admin@example.test",
			domain="Services",
		)
	)
	if result.get("status") != "ok" or not frappe.db.exists("Company", "TaxMate Test LLC"):
		raise RuntimeError("ERPNext setup failed")
	_seed_plans()
	frappe.db.set_single_value("Stock Settings", "enable_serial_and_batch_no_for_item", 1)
	frappe.defaults.set_user_default("Company", "TaxMate Test LLC", user="Administrator")
