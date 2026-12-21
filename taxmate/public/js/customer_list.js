// Administrator-only shortcuts to the native settings dialogs from TaxMate.
if (frappe.session.user === "Administrator") {
	const settings = (frappe.listview_settings.Customer ??= {});
	const previous = settings.onload;
	settings.onload = function (list) {
		previous?.call(this, list);
		const url = new URL(window.location.href);
		const tool = url.searchParams.get("tm_customer_tool");
		if (!["settings", "list"].includes(tool)) return;
		url.searchParams.delete("tm_customer_tool");
		window.history.replaceState(window.history.state, "", url);
		if (tool === "list") list.show_list_settings();
		else
			frappe.require("doctype_settings.bundle.js", () =>
				frappe.doctype_settings.open("Customer")
			);
	};
}
