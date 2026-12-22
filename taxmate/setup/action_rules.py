"""Client RPC ceilings. Each endpoint must still check its resource and company."""

PLATFORM = frozenset(
	"""
	get_assignment assign_accountant onboard_company_owner get_uae_tax_settings
	save_uae_tax_settings get_workflows get_workflow toggle_workflow_active
	create_workflow_template
	""".split()
)
OWNER = frozenset(
	"""
	start_checkout upload_company_logo invite_user update_user set_user_role set_user_enabled
	reset_user_password get_limits set_limits
	""".split()
)
CA = frozenset({"clients_dashboard"})
BOOKS = frozenset(
	"""
	print_render customer_print_selected customer_attach_pdf
	owner_dashboard authorize start open_panel page_result list_users get_user cancel amend delete
	bulk_delete mark_cleared get_uncleared_transactions get_uae_readiness_checklist
	get_e_invoice_mandate_status generate_e_invoice sync_e_invoice_status fetch_e_invoice_documents
	bulk_generate_e_invoices draft_purchase_invoice_from_incoming get_or_create_vat_201
	generate_vat_201 get_ct_elections make_payment_request make_payment_entry_from_request
	make_sales_order_work_orders make_mr_work_orders make_shipment_from_delivery_note
	make_installation_note_from_delivery_note make_delivery_trip_from_delivery_note
	make_subcontracting_order make_subcontracting_inward_order set_sales_order_status
	set_purchase_order_status update_dropship_received_qty set_purchase_receipt_status
	set_delivery_note_status declare_quotation_lost set_material_request_status update_items
	customer_rename customer_batch customer_collaborate attachments_remove
	""".split()
)
APPROVE = frozenset({"submit"})
DRAFT = frozenset(
	"""
	get_outstanding_invoices insert save convert_lead_to_customer set_pick_list_item_locations idp_upload idp_run idp_save
	idp_cancel_scan idp_scan_create idp_scan_save_edits idp_scan_make_draft idp_scan_cancel
	attachments_upload customer_change_item customer_link_supplier customer_change_link customer_annotate customer_duplicate make_sales_return make_purchase_return
	make_delivery_note make_sales_invoice make_sales_order_pick_list
	make_sales_order_material_request make_purchase_receipt make_purchase_invoice
	make_dn_sales_invoice make_si_delivery_note make_dn_return make_pr_purchase_invoice
	make_pr_return make_pr_stock_entry make_quotation_so make_customer_quotation
	make_lead_quotation make_supplier_quotation_quotation make_mr_supplier_quotation
	make_mr_pick_list make_opportunity_from_customer make_opportunity_from_lead
	make_quotation_from_opportunity make_supplier_quotation_from_opportunity
	make_rfq_from_opportunity make_rfq_from_material_request make_supplier_rfq
	make_supplier_quotation_from_rfq make_mr_purchase_order make_mr_purchase_orders_by_supplier
	make_mr_stock_entry make_supplier_quotation_po make_pick_list_from_dn
	""".split()
)
STAFF_DASHBOARD = frozenset({"accountant_dashboard"})
GENERAL = frozenset(
	"""
	list_my_companies switch_company list_plans get_billing_status list_company_addresses get_list
	get get_count group_by_count get_meta list_view_spec search_link get_versions get_party_details
	get_item_details apply_price_list apply_pricing_rule get_taxes_and_charges
	get_conversion_factor get_exchange_rate get_payment_terms get_credit_balance
	preview_taxes_and_totals get_account_tree get_defaults
	get_payment_entry resolve_payment_accounts resolve_internal_transfer_accounts
	get_je_account_details get_je_party_account get_accounting_dimensions run_report list_reports
	get_report_badges get_home fulfilment_summary linked_documents sales_order_work_order_items
	item_qty warehouse_stock stock_entry_item_details reconciliation_balance
	quotation_sales_order_allowed can_update_items mr_item_default_suppliers get_feature_flags
	awesome_search get_profile update_profile change_password update_ui_preferences get_session
	list_inbox mark_read mark_all_read get_catalog idp_surface idp_get_scan idp_scan_get
	print_formats form_layout attachments customer_overview customer_receivables
	customer_transactions customer_items customer_defaults customer_commission customer_lookup
	customer_activity party_address_contact connections_open_count
	""".split()
)

# Recovery and personal settings must remain available during selection or renewal.
PERSONAL = frozenset(
	"""
	get_session list_my_companies switch_company get_billing_status list_plans get_profile
	update_profile change_password update_ui_preferences get_feature_flags
	""".split()
)
RENEWAL = frozenset({"start_checkout"})
CLIENT = GENERAL | DRAFT | APPROVE | BOOKS
ROLE_ACTIONS = {
	"owner": CLIENT | OWNER,
	"accountant": CLIENT | CA | STAFF_DASHBOARD,
	"manager": GENERAL | DRAFT | APPROVE,
	"clerk": GENERAL | DRAFT | STAFF_DASHBOARD,
	"viewer": GENERAL | STAFF_DASHBOARD,
}


def allowed_actions(role: str | None, selected: bool, entitled: bool) -> frozenset[str]:
	actions = ROLE_ACTIONS.get(role, frozenset())
	if not selected:
		return actions & PERSONAL
	if not entitled:
		return actions & (PERSONAL | RENEWAL)
	return actions
