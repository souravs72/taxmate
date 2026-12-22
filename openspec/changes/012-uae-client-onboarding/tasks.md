# Phase 1 verification and release gates

Local checkpoint on taxmate.site, port 8001. No production rollout.

- [x] Record the 142 DocTypes in the local catalog and SPA routes, 192 catalog actions and 20 reports. See [company scope](company-scope.csv) and [API inventory](api-inventory.csv). A role ceiling is an upper bound subject to native permissions. The guest checks do not establish signed-in workflow coverage.
- [x] Require a single client role and a direct company grant. Require a unique CA per company and a single company for business staff. Guard company identity links and limit staff grants to the owner.
- [x] Lock the current company, compare assignment and company revision, revoke the old grant and devices, withdraw affected draft approvals and retain other clients. Preserve filed returns. Record old CA, new CA and reason in the Company timeline.
- [x] Exercise two CA portfolios, stale writes, lock contention, unassigned accounts, explicit switching, staff document permissions and Manager, Member and Viewer restrictions locally.
- [x] Reconcile the five UAE demo clients. Separate the platform company from the billing entity and the owner from the assigned accountant. Confirm exact grants and record ownership decisions.
- [x] Exercise a committed assignment, transfer and handback with disposable local accounts, a mobile token, a private file and an open support session. Reject stale writes and stale job contexts. Verify browser exports and direct native export restrictions.
- [x] Record assignments and owner decisions in restricted access events. Support owner-defined manager ceilings for sales, purchases and stock.
- [x] Exercise simultaneous filing review and transfer on separate connections, legacy queued report delivery, the live local Flow model, a synthetic OCR worker, signed ASP callbacks and payment callback replay.
- [x] Provide a company-scoped assignment operator, restrict the operator API and validate staff report permissions. Verify catalog registration and guest rejection.
- [ ] Obtain independent review for the mobile authentication paths and the public ASP endpoint. Finish authenticated action permutations, provider sandbox validation and isolation sign-off before moving to Phase 2.

## Signed-in action checks on 22 December 2026

[Action results](phase-one-actions.csv) cover the 192 catalog methods for Owner, Accountant, Manager, Member and Viewer. Each column records the response from the selected Brightpath demo company on port 8001. The matrix uses the following conventions.

- **403** means the method was absent from that role's catalog and a direct POST with an authenticated session and CSRF token was refused. All 282 hidden combinations returned 403. For a GET-only method a POST alone cannot establish the reason for denial. A separate automated dispatch test calls the role guard for all 960 combinations.
- **200** means the method was visible and a request with demo parameters succeeded. There were 215 successful requests, including Customer details, linked information, pricing, inbox, reports and dashboards. This records HTTP outcomes only.
- **listed** means the entry was visible. The matrix did not execute these 463 combinations. Some have separate transaction tests below. Full successful workflow coverage is still open.

Separate HTTP runs created and edited Leads, rejected foreign company writes and checked deletion against native permissions. All five roles were refused a foreign customer on a Quotation. Owner and Accountant submitted, mapped to Sales Order and cancelled their own test quotations. Manager and Member created drafts and received 403 on submission with no delegated amount. Viewer creation was refused. Temporary users and documents were removed. The platform Administrator and assignment operator have separate browser and transfer checks.

The CA portfolio showed only one eligible company out of two before renewal, then both. An individual dashboard request for the other company was refused in both runs. Trials for Al Noor, Gulfline, Olive Grove and Al Madina were extended on the demo site through 29 December 2026. No payment was recorded. Brightpath remains the seller.

### Local configuration and deployment prerequisites

- Back up the site and synchronize the ERPNext schema before rollout. The demo site lacked Item Standard Cost, causing cancellation of Stock Reconciliation to fail. The local repair used a targeted ERPNext DocType reload.
- On the shared demo site, automatic insertion and updating of Item Price from transaction rates are off in Stock Settings. Automatic insertion attempted to create an unscoped shared price on a client quotation. Keep these settings off on comparable shared sites and verify with a new quotation. This is site configuration, not a migration.
- ASP delivery requires a hexadecimal HMAC-SHA256 in X-Webhook-Signature over the exact request body, optionally prefixed with sha256=. The plaintext secret header is no longer accepted. Verify the provider's signing convention before enabling delivery. Mixed mobile and browser credentials are refused.
- The targeted local runs passed 142 access and related tests, 26 mobile and billing tests and 120 of 123 broader regression tests. The remaining three passed separately with temporary draft receipts, a draft Delivery Note and a default sales tax template in a rolled-back transaction. The broader run used selected test cases on the demo site without class-wide fixture setup. The full bench suite remains outstanding.
- Frappe Semgrep still flags five items for review. Four relate to mobile authentication and one to the guest ASP callback. The deployment gate remains open for independent review and real sandbox integrations. No production changes were made.

## 22 December 2026 local verification

[HTTP results](phase-one-http.csv) show 810 requests on port 8001 across five active roles. For each role, the runner requested each of 142 DocTypes via the list API, using a foreign company filter where the catalog specified a company column. It checked the returned company column against the active company when present. The other 20 requests ran reports with a foreign company filter. The report API pins the selected company. The runner checked for foreign company names in the response. A 200 may represent an empty or filtered result. A 403 represents a refusal. These checks do not exercise every mutation, every report filter or every row.

The [active company control](phase-one-active-company.csv) repeats the list checks against the selected company for all five roles, adding 710 requests. Both roles responsible for the books received successful list responses on 117 DocTypes. The 25 blocked or platform-only DocTypes remained unavailable.

All 192 catalog actions resolved to authenticated methods. A guest GET returned 403 for each. EmaraTax Export now uses the module path derived by Frappe. UAE statutory reports were visible to the owner and CA and refused for all three staff roles. Browser checks covered the restricted assignment operator at widths of 390 and 1280 pixels. An operator without a direct grant could not assign a CA. The transfer test used disposable users and removed them after testing.

Two database connections tested CT and VAT approval attempts while a transfer held the Company lock. A queued report for a client user was rejected before delivery even under an Administrator worker. Both local Flow agents returned AED 535 for an AED 735 invoice less an AED 200 payment. The local OCR job reached Review with simulated extraction. No external files were submitted.

The signed callback test used a temporary secret in a rollback transaction with simulated XML and PDF responses. The replay scheduled no duplicate downloads. The HTTP endpoint rejected an unsigned request with 401. The Frappe Semgrep guest whitelist finding remains open for independent review. A provider callback arrives without a browser session. The handler restricts requests to POST and validates the configured secret before processing. Never disable signature checks to test delivery.

Payment checks used a local subscription with simulated invoice, request and payment evidence. A partial payment left the subscription on trial, full settlement activated it and replay preserved the end date. These checks do not confirm provider delivery or perform a real charge. Before deployment, migrate the subscription schema and reconcile unpaid checkouts created before the pending checkout field existed.

## Local evidence

The local UAE demo now contains one platform company and five clients with one confirmed owner and one different CA each. The two CAs manage two and three companies respectively. This is demo data only. Ten marker identities without valid grants retain no client access. Non-UAE ERPNext fixtures still appear in the exception inventory. The two remaining companies whose names start with `_Test` have linked records. Never force their deletion.

The local browser and HTTP checks used 28 marker identities, Administrator and a temporary Manager. They covered portfolio membership, stale selections, native API and workflow denials, Team, assignment cancellation, role selection, manager Sales Orders, Flow editor mounting and Customer and Trial Balance CSV downloads for the Owner and CA. The temporary Manager and committed transfer fixtures were removed. The old browser and mobile credentials failed after transfer. Giving the same CA the company again did not restore access to the previous chat or queued work. A separate competing database transaction timed out on the assignment lock. An isolated Redis queue with a Frappe worker accepted the current context and rejected an expired grant.

The automated access suite consists of test_company_isolation, test_company_switcher, test_company_access and test_access_integration. Use a migrated test site with two companies, a selected company with a sole owner, and the Manager marker installed. Run each with `bench --site <test-site> run-tests --module taxmate.tests.<module>`. The integration tests isolate transaction callbacks and roll back fixtures. The local verification used a site-initialized unittest runner. Standalone UAE unit tests and targeted filing checks supplement this suite.

## Operational constraints

A transfer signs the former accountant out across devices. Remaining companies still belong to that accountant after sign-in. Never select a replacement based on a blank field alone. Unconfirmed legacy access stays available only when the direct unrestricted grant is unambiguous. Administrator may assign for the selected company. For delegation, create a separate non-client identity with only the TaxMate Assignment Operator role and a direct Company User Permission per client. Enable Apply To All DocTypes and Hide Descendants. The operator opens the assignment screen directly and cannot access the client books through the TaxMate APIs. Each change records the actor and reason. System Manager alone no longer grants assignment authority. Other administrative functions still use the existing provider identity.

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
