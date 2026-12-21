# Design
Use site metadata and scoped ERPNext APIs. Keep quick entry in one Customer insert. Never rewrite linked records on ordinary saves. Use mapped unsaved destinations. Keep restricted lookup targets outside general CRUD.

## Follow-up
Use the Frappe timeline data sources and communication controller. Keep recipient notification opt-in. Check company and document permissions before each selected-row operation, with a single request transaction. Expose permitted scalar fields as optional list columns and filter choices. Open native administration tools only for Administrator through the existing Desk gate. Test writes inside rollback-only transactions with notification and mail delivery intercepted.

Follow the installed Customer section visibility and collapse rules, while retaining the company boundary on every save. Set and unset primary links on the Customer, and unlink through Frappe's remove_link without deleting the related document. Reject unrelated targets and stale changes.

### Live parity follow-up
Use the active site's Desk layout for new and saved Customers. Keep every available tab in view at 360–1440px and expose collapsed fields and grids through a visible field selector. Respect read-only types independently of the metadata flag. Seed company-specific rows from the active company and invalidate dependent links on change. Use the installed Frappe PDF implementation behind Customer scope and permission checks. Delegate template management to the native Desk dialog for administrators without forwarding unsaved values.

On new forms Desk replaces the initial route with a generated temporary name before refresh. Consume the initial template request once, only for that new Customer route, even when the query has already been stripped.
