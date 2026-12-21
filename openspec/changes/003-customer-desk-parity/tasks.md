- [x] Compare site metadata with the installed Customer form, list scripts and Desk browser states.
- [x] Align the seven new and eleven saved tabs, controls, quick entry and primary party links.
- [x] Implement Customer actions, reports, overview, items, activity and hold indicator in TaxMate.
- [x] Exercise desktop and mobile views, restricted access, rollback-only edits, build and static checks.
- [x] Verify outbound email envelopes, assignment and share notification requests with delivery intercepted.
- [x] Exercise supplier linking with common party accounting disabled and enabled in a rolled-back transaction.
- [x] Compare collapsed and expanded sections and mandatory markers for new and saved customers.
- [x] Verify primary link changes and unlinking without deleting the linked record.
- [x] Exercise administrator dialogs, timeline paging, quick filters, bulk edits, export and printing.

## Verification boundaries

The site tests use temporary sessions and rollback transactions. External notification delivery, production rollout, and every possible combination of custom roles, app integrations and site configuration are outside the verified results. Administrative dialogs run in Desk. Column and quick-filter preferences use browser storage. Bulk edits use the server-approved Customer field list.

### Live verification
- [x] Compare tab labels, visible fields, required flags and tables for new and saved forms.
- [x] Verify narrow screens, field navigation, account lookups and menu access without changing customer records.
