# Phase 1 verification and release gates

Local checkpoint on taxmate.site, port 8001. No production rollout.

- [x] Record the 142 DocTypes in the local catalog and SPA routes, 186 catalog actions and 20 reports. See [company scope](company-scope.csv) and [API inventory](api-inventory.csv). A role ceiling is an upper bound subject to native permissions. Entries marked review still need endpoint tests.
- [x] Require a single client role and a direct company grant. Require a unique CA per company and a single company for business staff. Guard company identity links and limit staff grants to the owner.
- [x] Lock the current company, compare assignment and company revision, revoke the old grant and devices, withdraw affected draft approvals and retain other clients. Preserve filed returns. Record old CA, new CA and reason in the Company timeline.
- [x] Exercise two CA portfolios, stale writes, lock contention, unassigned accounts, explicit switching, staff document permissions and Manager, Member and Viewer restrictions locally.
- [ ] Reconcile the exception report with the platform team. Run `bench --site taxmate.site execute taxmate.setup.access_audit.exceptions` in a private terminal. It includes account and company names. Validate the mandates before confirming the unique grants in Team. Resolve competing owners using authoritative client documents.
- [ ] Prove a committed transfer on disposable tenants with open tabs, a queued report, existing download links, mobile sessions and delayed workers. Verify both successful revocation and recovery. Exercise simultaneous filing approval. Verify Flow, background jobs, native Desk reports, bulk export, IDP and billing callbacks independently.
- [ ] Review the four existing mobile authentication scan findings. Confirm approval limits and replace timeline-only assignment history with a durable restricted history before rollout.
- [ ] Obtain isolation sign-off before starting subscription entitlements.

## Local evidence

The seven UAE companies have five unconfirmed single CA grants and two missing CA grants. Five companies have an unconfirmed single owner, one has competing owners and one has no owner. This inventory covers local fixtures. It is not a production census.

The port 8001 checks used 28 existing marker accounts, Administrator and a temporary Manager. The temporary user was removed. Browser checks covered the Team screen, assignment cancellation, staff role selection and Sales Orders. Security tests exercised direct company access, attachments, workflows, team administration, platform settings and the company switcher. The separate transfer test used real database locks, a competing connection with a one-second lock timeout, and rollback. No existing CA or owner was reassigned permanently.

The automated access suite consists of test_company_isolation, test_company_switcher, test_company_access and test_access_integration. Use a migrated test site with two companies, a selected company with a sole owner, and the Manager marker installed. Run each with `bench --site <test-site> run-tests --module taxmate.tests.<module>`. The integration tests isolate transaction callbacks and roll back fixtures. The local verification used a site-initialized unittest runner. Standalone UAE unit tests and targeted filing checks supplement this suite.

## Operational constraints

A transfer signs the former accountant out across devices. Remaining companies still belong to that accountant after sign-in. Never select a replacement based on a blank field alone. Unconfirmed legacy access stays available only when the direct unrestricted grant is unambiguous. The platform is still represented by Administrator or a System Manager without a client marker. A dedicated least-privilege operator and audited support path remain release work.

Direct client access to unscoped records such as Item Price, raw ToDo, IDP Message and Salary Component is held back pending a company-specific data model. The filtered notification inbox is separate. Shared reference data is read-only for clients. Operational approval is currently by document type. There is no configured monetary delegation ceiling.

## Verification notes

Run live browser checks separately from switcher tests. Both can use the operator's session defaults, and a concurrent selection change correctly rejects a stale assignment page. One parallel run returned 403 for that reason. The subsequent isolated run passed.

The Frappe scan reported four existing findings in mobile_auth.py. The baseline file had six. Device lookup now reads the current revocation state directly. Remaining findings concern the authentication hook's user switch, the site-prefixed Redis device touch throttle, the after-response touch commit and the guest password reset wrapper. These require security review. No rules were suppressed. The full legacy bench suite and all catalog action permutations have not been run.
