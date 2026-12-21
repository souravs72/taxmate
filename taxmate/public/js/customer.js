// Open the native template manager with Desk's own template permissions.
frappe.ui.form.on("Customer", {
	refresh(frm) {
		if (frappe.session.user !== "Administrator") return;
		const url = new URL(window.location.href);
		if (url.searchParams.get("tm_customer_tool") !== "templates") return;
		url.searchParams.delete("tm_customer_tool");
		window.history.replaceState(window.history.state, "", url);
		return frm.toolbar.template_manager.show_manage_dialog();
	},
});
