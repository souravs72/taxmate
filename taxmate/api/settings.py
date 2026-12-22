"""Feature-flag API for the TaxMate SPA industry packs.

Callers: taxmate.api catalog action get_feature_flags; frontend METHOD.getFeatureFlags,
AppShell buildNav. Schema: TaxMate Settings (Single) — optional toggles; also
detects installed apps (pos_next) for POSNext sidebar link and Team add-on roles.
User: "Check if we have installed POSNext... add it to frontend... roles could be
multiple select... union of permissions."
"""

from __future__ import annotations

import frappe

from taxmate.api.resource import require_login
from taxmate.api.spa_routes import SPA_DOC_ROUTES, spa_list_path
from taxmate.setup.spa_roles import available_addon_roles


def _sidebar_access(*, compliance_only: bool = False) -> dict[str, bool]:
	"""A shared list (tax templates) remains available with access to either type."""
	paths = {}
	for dt in SPA_DOC_ROUTES:
		if compliance_only and not dt.startswith("UAE "):
			continue
		path = spa_list_path(dt)
		if not path:
			continue
		if path.startswith("/tax-templates/"):
			path = "/tax-templates"
		paths.setdefault(path, False)
		if not paths[path] and frappe.db.exists("DocType", dt, cache=True):
			allowed = frappe.has_permission(dt, "read")
			paths[path] = bool(allowed)
	from taxmate.setup.access import client_role
	from taxmate.setup.access_rules import permits
	from taxmate.setup.company_owner import is_app_provider

	role = client_role(frappe.session.user)
	if not is_app_provider():
		paths["/tax-settings"] = False
		paths["/workflows"] = False
	paths["/uae-readiness"] = is_app_provider() or role in ("owner", "accountant")
	if role:
		for dt in SPA_DOC_ROUTES:
			path = spa_list_path(dt)
			if path in paths and not permits(role, dt, "read"):
				paths[path] = False
	return paths


@frappe.whitelist(methods=["GET"])
def get_feature_flags() -> dict:
	"""Return feature flags for optional SPA modules and installed add-ons."""
	require_login()

	installed = set(frappe.get_installed_apps())
	pos_next = "pos_next" in installed
	# The WPS Agent field on Bank Account only exists with the UAE WPS app.
	wps = "uae_wps" in installed

	flags: dict = {
		"sidebar_access": _sidebar_access(),
		"enable_pos": True,
		"enable_serial": True,
		"enable_loyalty": True,
		"enable_bom": True,
		"enable_assets": True,
		"enable_pick_list": True,
		"enable_pos_next": pos_next,
		"enable_wps": wps,
		"pos_next_url": "/pos" if pos_next else None,
		"addon_roles": available_addon_roles() if pos_next else [],
	}

	try:
		if frappe.has_permission("TaxMate Settings", "read"):
			doc = frappe.get_single("TaxMate Settings")
			# Future: map real flag fields here, e.g.:
			# flags["enable_pos"] = bool(doc.get("enable_pos", True))
			_ = doc
	except Exception:
		pass

	return flags
