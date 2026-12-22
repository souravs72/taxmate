# Phase 1 verification and release gates

Local checkpoint on taxmate.site, port 8001. No production rollout.

- [x] Record the 142 DocTypes in the local catalog and SPA routes, 192 catalog actions and 20 reports. See [company scope](company-scope.csv) and [API inventory](api-inventory.csv). A role ceiling is an upper bound subject to native permissions. Entries marked review still need endpoint tests.
- [x] Require a single client role and a direct company grant. Require a unique CA per company and a single company for business staff. Guard company identity links and limit staff grants to the owner.
- [x] Lock the current company, compare assignment and company revision, revoke the old grant and devices, withdraw affected draft approvals and retain other clients. Preserve filed returns. Record old CA, new CA and reason in the Company timeline.
- [x] Exercise two CA portfolios, stale writes, lock contention, unassigned accounts, explicit switching, staff document permissions and Manager, Member and Viewer restrictions locally.
- [x] Reconcile the five UAE demo clients. Separate the platform company from the billing entity and the owner from the assigned accountant. Confirm exact grants and record ownership decisions.
- [x] Exercise a committed assignment, transfer and handback with disposable local accounts, a mobile token, a private file and an open support session. Reject stale writes and stale job contexts. Verify browser exports and direct native export restrictions.
- [x] Record assignments and owner decisions in restricted access events. Support owner-defined manager ceilings for sales, purchases and stock.
- [ ] Exercise simultaneous filing approval and transfer, previously queued report delivery, external OCR and ASP callbacks, Flow model completion and end-to-end billing callbacks on isolated fixtures.
- [ ] Complete the remaining catalog review, resolve operator privileges, review mobile findings independently and obtain isolation sign-off before starting subscription entitlements.

## Local evidence

The local UAE demo now contains one platform company and five clients with one confirmed owner and one different CA each. The two CAs manage two and three companies respectively. This is demo data only. Ten marker identities without valid grants retain no client access. Non-UAE ERPNext fixtures still appear in the exception inventory. The two remaining companies whose names start with `_Test` have linked records. Never force their deletion.

The local browser and HTTP checks used 28 marker identities, Administrator and a temporary Manager. They covered portfolio membership, stale selections, native API and workflow denials, Team, assignment cancellation, role selection, manager Sales Orders, Flow editor mounting and Customer and Trial Balance CSV downloads for the Owner and CA. The temporary Manager and committed transfer fixtures were removed. The old browser and mobile credentials failed after transfer. Giving the same CA the company again did not restore access to the previous chat or queued work. A separate competing database transaction timed out on the assignment lock. An isolated Redis queue with a Frappe worker accepted the current context and rejected an expired grant.

The automated access suite consists of test_company_isolation, test_company_switcher, test_company_access and test_access_integration. Use a migrated test site with two companies, a selected company with a sole owner, and the Manager marker installed. Run each with `bench --site <test-site> run-tests --module taxmate.tests.<module>`. The integration tests isolate transaction callbacks and roll back fixtures. The local verification used a site-initialized unittest runner. Standalone UAE unit tests and targeted filing checks supplement this suite.

## Operational constraints

A transfer signs the former accountant out across devices. Remaining companies still belong to that accountant after sign-in. Never select a replacement based on a blank field alone. Unconfirmed legacy access stays available only when the direct unrestricted grant is unambiguous. The platform is still represented by Administrator or a System Manager without a client marker. A dedicated least-privilege operator and audited support path remain release work.

Direct client access to unscoped records such as Item Price, raw ToDo, IDP Message and Salary Component is held back pending a company-specific data model. The filtered notification inbox is separate. Shared reference data is read-only for clients. A manager can submit only eligible documents within a positive owner-defined limit in company currency. Missing values and zero limits require owner approval. Stock entries use the greater absolute incoming or outgoing value.

## Verification notes

Run live browser checks separately from switcher tests. Both can use the operator's session defaults, and a concurrent selection change correctly rejects a stale assignment page. One parallel run returned 403 for that reason. The subsequent isolated run passed.

The Frappe scan reported four existing findings in mobile_auth.py. The baseline file had six. Device lookup now reads the current revocation state directly. Remaining findings concern the authentication hook's user switch, the site-prefixed Redis device touch throttle, the after-response touch commit and the guest password reset wrapper. The user switch follows device verification, the throttle limits writes, the touch commits after the response and the reset wrapper delegates credential checks to Frappe. Independent review remains open. No Frappe scan rules were suppressed. The full legacy bench suite and all catalog action permutations have not been run.


## Billing cutover

Run `bench --site taxmate.site execute taxmate.billing.setup_gateway.status --kwargs '{"billing_company_name":"Ascra Technology LLP"}'` to check the candidate without changing invoices or exposing credentials. A bank ledger alone is insufficient. Validate the default active AED ledger, the Stripe configuration, the matching gateway account and a sandbox checkout and callback before switching the seller. The local billing company remains unchanged.

## Setup sequence

1. Platform staff select the legal company, confirm the owner and assign one CA. Show existing assignments before requesting a change reason.
2. The owner reviews the team and invites staff. Manager limits are optional and follow the team list. Zero keeps approval with the owner.
3. The platform or assigned CA completes the company profile during restricted setup. Activation requires review. This restricted onboarding workflow is planned for a later phase.
