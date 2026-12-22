"""Run with Playwright, TAXMATE_STATE (private browser state) and TAXMATE_COMPANY.

Use an English Owner or CA session on the local demo. Intercept an ESR fixture
and every workflow POST so the regression test never files a real record.
"""

import os
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

ORIGIN = "http://127.0.0.1:8001"


def check_lifecycle(page, company: str):
	record = {
		"doctype": "UAE ESR Filing",
		"name": "LOCAL-ESR-REVIEW",
		"company": company,
		"docstatus": 0,
		"modified": "revision-0",
		"financial_year_start": "2022-01-01",
		"financial_year_end": "2022-12-31",
	}
	calls = []

	def read(route):
		query = parse_qs(urlparse(route.request.url).query)
		if query.get("doctype") != [record["doctype"]]:
			return route.continue_()
		assert query["name"] == [record["name"]]
		route.fulfill(json={"message": record})

	def change(route):
		method = urlparse(route.request.url).path.split(".")[-1]
		assert method == ("submit", "cancel", "amend")[len(calls)]
		params = route.request.post_data_json
		identity = params["doc"] if method == "submit" else params
		for key in ("name", "doctype", "modified"):
			assert identity[key] == record[key]
		calls.append(method)
		if method == "amend":
			record["name"] += "-1"
		record.update(docstatus=len(calls) % 3, modified=f"revision-{len(calls)}")
		route.fulfill(json={"message": record})

	page.route("**/taxmate.api.resource.get?*", read)
	page.route("**/taxmate.api.workflow.*", change)
	page.on("dialog", lambda dialog: dialog.accept())
	page.goto(f"{ORIGIN}/taxmate/esr/{record['name']}")
	for label in ("Submit", "Cancel", "Amend"):
		page.get_by_role("button", name=label, exact=True).first.click()
	page.wait_for_url("**/esr/LOCAL-ESR-REVIEW-1")
	page.get_by_role("button", name="Submit", exact=True).first.wait_for()
	assert calls == ["submit", "cancel", "amend"]


if __name__ == "__main__":
	with sync_playwright() as playwright:
		browser = playwright.chromium.launch()
		context = browser.new_context(storage_state=os.environ["TAXMATE_STATE"], service_workers="block")
		check_lifecycle(context.new_page(), os.environ["TAXMATE_COMPANY"])
		browser.close()
