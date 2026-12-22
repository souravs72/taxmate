# Phase 1 access contract

Use Company.taxmate_assigned_accountant as the unique current CA and Company.custom_taxmate_owner as the primary owner. Require corresponding explicit Company User Permissions. Until operator reconciliation, preserve an existing unique unrestricted legacy grant only when there is no designation and no competing principal. Reject mixed markers and multi-company business identities. Never write inferred assignments. Treat the operator as a separate identity. Reject direct edits to identity links. Lock Company and require the expected version on transfers. Revoke the previous company grant, protect other clients and record who changed what and why. Recheck authoritative grants even with cached Frappe defaults.

Use a Manager marker and retain the clerk key as Member for compatibility. Allow managers to submit only ordinary operational documents. Restrict members to drafts and auditors to reads. Keep site-wide provider settings outside client roles. Apply restrictions on top of Frappe's native permissions. A missing company must never select all tenants.

## Revocation across channels

Bind each support conversation and user-initiated background job to its initiating identity, role, exact company and current unrestricted grant ID. A transfer removes that grant. Reassignment creates a new ID and cannot revive older conversations or jobs. Restrict Flow history to current bindings and disable sharing. Verify export authorization immediately before downloading. Reject direct native bulk exports from tenant identities, require an active entitlement and verify every company on portfolio exports. Exercise revocation with disposable identities, never by transferring a real client's mandate.

## Local release checks

Serialize filing actions and CA transfers in company then filing order. Read the current mandate under lock before accepting a reviewer. Inspect the queued report owner and recipient even when the worker runs under an operator identity.

Separate the pending checkout snapshot from the last settled invoice. Only a submitted, fully paid operator invoice matching the stored request, customer, company, currency, amount, plan and cycle can activate a subscription. Serialize concurrent checkouts and callbacks on the subscription. Replayed and partial payments cannot extend access. Use synthetic integration fixtures and never send client documents or money to external providers in demo tests.

### Phase 1 signed-in action boundaries

Classify each catalog method once by the minimum permitted role and whether it needs a current, entitled company. Resolve the same policy for catalog discovery and authenticated HTTP dispatch. Keep document permissions, assignment checks, approval limits and provider-only controls in the service layer. Preserve company selection, personal preferences and renewal when no active subscription is available. Missing classifications must fail closed for clients. A permitted catalog entry never grants document access.

Device credentials must not change an authenticated browser's identity. Require signed ASP bodies, reject malformed signed events before inserting logs and verify retries using synthetic documents. Verify role visibility, direct denials and successful transaction paths separately on the local site.

For client requests, require the selected company for individual accounting helpers and for every deletion. The CA portfolio may aggregate other assigned clients only after checking each entitlement. Preserve Frappe Administrator's native document lifecycle for local administration, with no additional client or delegated operator rights. Keep regression fixtures company-specific and independent of language and quotation expiry.

Validate customer, supplier, address, contact and item links on commercial documents and child rows across native Frappe and TaxMate saves. Resolve dynamic links using their declared target. Batch ownership reads by master type. Allow shared untagged items according to the existing master policy. Client permissions never follow a foreign party, including when a price list is already present.
