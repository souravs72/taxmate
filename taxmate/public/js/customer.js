// Open the native template manager with Desk's own template permissions.
frappe.ui.form.on("Customer", {
	refresh(frm) {
		if (frappe.session.user !== "Administrator" || frm.tm_templates_opened) return;
		const url = new URL(window.location.href);
		// Desk replaces new-customer-1 with a generated name before the first refresh.
		const navigation = performance.getEntriesByType("navigation")[0];
		const initial = navigation && new URL(navigation.name);
		const newRequest =
			frm.is_new() &&
			initial?.pathname === "/desk/customer/new-customer-1" &&
			initial.searchParams.get("tm_customer_tool") === "templates";
		if (!newRequest && url.searchParams.get("tm_customer_tool") !== "templates") return;
		frm.tm_templates_opened = true;
		url.searchParams.delete("tm_customer_tool");
		window.history.replaceState(window.history.state, "", url);
		return frm.toolbar.template_manager.show_manage_dialog();
	},
});
