# Design
Use site metadata and scoped ERPNext APIs. Keep quick entry in one Customer insert. Never rewrite linked records on ordinary saves. Use mapped unsaved destinations. Keep restricted lookup targets outside general CRUD.

## Follow-up
Use the Frappe timeline data sources and communication controller. Keep recipient notification opt-in. Check company and document permissions before each selected-row operation, with a single request transaction. Expose permitted scalar fields as optional list columns and filter choices. Open native administration tools only for Administrator through the existing Desk gate. Test writes inside rollback-only transactions with notification and mail delivery intercepted.

Follow the installed Customer section visibility and collapse rules, while retaining the company boundary on every save. Set and unset primary links on the Customer, and unlink through Frappe's remove_link without deleting the related document. Reject unrelated targets and stale changes.
