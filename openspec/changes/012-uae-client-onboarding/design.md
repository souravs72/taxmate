# Phase 1 access contract

Use Company.taxmate_assigned_accountant as the unique current CA and Company.custom_taxmate_owner as the primary owner. Require corresponding explicit Company User Permissions. Until operator reconciliation, preserve an existing unique unrestricted legacy grant only when there is no designation and no competing principal. Reject mixed markers and multi-company business identities. Never write inferred assignments. Treat the operator as a separate identity. Reject direct edits to identity links. Lock Company and require the expected version on transfers. Revoke the previous company grant, protect other clients and record who changed what and why. Recheck authoritative grants even with cached Frappe defaults.

Use a Manager marker and retain the clerk key as Member for compatibility. Allow managers to submit only ordinary operational documents. Restrict members to drafts and auditors to reads. Keep site-wide provider settings outside client roles. Apply restrictions on top of Frappe's native permissions. A missing company must never select all tenants.

## Revocation across channels

Bind each support conversation and user-initiated background job to its initiating identity, role, exact company and current unrestricted grant ID. A transfer removes that grant. Reassignment creates a new ID and cannot revive older conversations or jobs. Restrict Flow history to current bindings and disable sharing. Verify export authorization immediately before downloading. Reject direct native bulk exports from tenant identities, require an active entitlement and verify every company on portfolio exports. Exercise revocation with disposable identities, never by transferring a real client's mandate.

## Local release checks

Serialize filing actions and CA transfers in company then filing order. Read the current mandate under lock before accepting a reviewer. Inspect the queued report owner and recipient even when the worker runs under an operator identity.

Separate the pending checkout snapshot from the last settled invoice. Only a submitted, fully paid operator invoice matching the stored request, customer, company, currency, amount, plan and cycle can activate a subscription. Serialize concurrent checkouts and callbacks on the subscription. Replayed and partial payments cannot extend access. Use synthetic integration fixtures and never send client documents or money to external providers in demo tests.
