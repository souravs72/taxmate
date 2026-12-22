# UAE Compliance delivery tracker

## First implementation · 22 December 2026

- [x] Align retry, status sync, invoice routes and filter options with the provider log. Reset selection on context changes, prevent overlapping requests and report unconfirmed invoice references.
- [x] Block client creation and removal of transmission logs. Allow a reference for provider non-receipt on an eligible failed log. Protect invoice, company, payload and transmission state during form saves.
- [x] Pin the company in five register forms. Check document permissions and the original revision. Replace free-text invoice and party fields. Enforce customer, supplier and purchase invoice ownership and supplier agreement.
- [x] Validate VAT periods and VAT group membership, preserve incomplete rows, and distinguish calculated Capital Goods totals. Align required fields with the five register schemas.
- [x] Make overdue labels distinct, identify late filings on phones, reduce unnecessary pagination and improve empty states and links.
- [x] Route both dashboard readiness cards to a company checklist. Keep provider settings out of client navigation and search. Show an explanatory recovery screen for a direct visit.
- [x] Run local verification, build and static checks. See results below.

## Release work in order

1. **P0 · E-invoicing, platform and QA.** Use sandbox credentials and known provider IDs. Simulate failed, queued, submitted, accepted and rejected responses for both invoice types. Check a timeout followed by a late callback, two concurrent retries, stale selection after a transfer, and mixed results on multiple pages. Confirm exactly one fiscal transmission per UUID in the provider portal. Review raw provider payload visibility and evidence history. Verify credential rotation and masking with a disposable provider configuration. Block release until reconciled.
2. **P0 · Company isolation, platform and QA.** Resolve demo assignment exceptions separately from customer records. Test every menu and mutation as assigned and unrelated accountants, Owner, Manager, Member, Viewer, operator, Administrator and Guest. Include saved records, child rows, downloads, exports, cached tabs, direct API calls, company switches, plan removal and a mid-session transfer. Verify VAT group authority for every company and avoid offering creation to users without a second eligible company. Denials must leave no changes, side effects or foreign data.
3. **P1 · Filing workflow, compliance engineering and CA.** Apply the VAT, Corporate Tax, ESR, UBO and Late Filings tests in [the audit](proposal.md). Build period suggestions from registration, replace technical log titles, make review and correction actions explicit, and expose evidence requirements before submission. Reconcile displayed amounts and exports with source ledgers using signed-off fixtures. Have a UAE reviewer confirm period and regime applicability.
4. **P1 · Registers, ERP engineering and QA.** Exercise each register from draft through its supported lifecycle. Include mixed assets, locked periods, duplicate claims, edits after source changes and cancellation. Reconcile adjustments against VAT boxes and party flags against CT reports. Prove no silent deletion of member or asset rows.
5. **P1 · Interface, design and QA.** Test Arabic and RTL, keyboard paths, contrast, reduced motion, dark mode, tablet widths and long names. Resolve the shared trial banner crowding the first mobile viewport. Reduce repetitive labels, expose the next due action and replace implicit disabled states with specific inline explanations. Use the [acceptance criteria](design.md) before sign-off.

## Local engineering evidence

- Port 8001, Chromium at 1440 and 390 pixels. Owner and Accountant opened 12 menu destinations and 10 creation URLs each. Administrator opened all 12 destinations. Direct client visits to provider settings showed the access message. No page exceptions, failed method calls or horizontal page overflow were recorded during these passes. A subsequent pass repeated the five revised registers, setup checklist and settings on both client roles.
- On Brightpath, the checklist reported 7 of 10. Tested member add and remove, incomplete group blocking, reversed VAT dates, calculated outputs, and invoice and party suggestions. Landed Cost Voucher returned an empty list. No external transmission or authority filing was made.
- Local Frappe rollback fixtures covered CT and VAT review, private receipts, VAT group reconciliation and a rejected cross-company operation. On a generated failed transmission the Owner saved a non-receipt reference and a change to Accepted was refused. No fixture was retained.
- 276 UAE unit tests and 142 access regression tests passed. The inventory separately reported 10 missing accountant entries, 9 missing owner entries, 7 viewer and 3 owner entries without a valid grant and 1 unconfirmed owner entry. These are audit rows, not distinct client counts.
- Three frontend test files passed, including the new action and membership rules. TypeScript and Vite production build passed with a bundle size warning. Ruff passed. Frappe Semgrep ran 46 rules on 27 changed source files with zero findings. These checks do not cover all release scenarios above.

## Second implementation acceptance criteria

- Poll results must match the requested log under lock. Ambiguous IDs, moved references, cancelled transmissions and stale events must never produce a successful sync result. One invalid retry row must not stop the batch. Preserve the prior non-receipt reference in the audit history.
- Enforce the same compliance permissions for menus, direct routes, documents and page search. Verify with local sessions and temporary users, without issuing a real provider call.
- Suggest VAT dates from company frequency and stagger only when configured. Keep date edits local to the company. Link notices to their exact source and reconcile postponed and completed obligations. Reject mismatched companies, source types and duplicate manual notices.

## Second pass results · local site on port 8001

| Area | Implemented and checked | Open acceptance work |
|---|---|---|
| Transmission monitoring | Match the provider ID, company, invoice, log and UUID before applying a poll. Preserve terminal states. Isolate failed rows in retry jobs. A simulated provider rejected a submitted invoice, replay was ignored and a different CA was refused. | Reconcile provider sandbox callbacks, timeouts, two simultaneous retries and archived evidence. No external document was sent. |
| Access | Apply role ceilings to list metadata, page search, sidebar and direct navigation. Restrict transmission logs and late notices to financial roles and platform administration. Hide VAT group creation for clients without two UAE companies. | Review the scope decision with the platform team. Check historic group visibility following reassignment. Verify subscription changes and stale browser sessions. |
| Filing dates and notices | Suggest the most recent completed VAT period from the saved schedule, with manual entry if unavailable. For 22 December the monthly test returned November and the February stagger returned August through October. Derive reminder dates and statuses from the source. The duplicate, postponed, cleared and direct source link checks passed. | Check special first registration periods and backfill any old cancelled records under a separate data review. |
| ESR and UBO | Use the Frappe form layout for editing, preserve the reviewed revision, display open deadlines and the last UBO review. The Owner and CA opened and discarded a register review. The Owner saved a UBO record in a rolled-back test. | Test attachments, translated layouts, complex ownership changes, corrections and the final browser submission path. |
| Register actions | Added confirmation and revision checks to submit, cancel and amend. In separate rollback runs both the Owner and CA created five register drafts, submitted a complete ESR record, submitted, cancelled and amended Customs, and saw incomplete ESR, Bad Debt and Capital Goods submissions refused. A stale Customs revision was rejected. | Browser clicks and error recovery for the final lifecycle controls remain pending. The button test was stopped before launch by an approval service credit failure. Run this before merging. |

The local Chromium runs covered the 11 company menu routes, provider settings and readiness for Owner, two CAs, Administrator, Manager, Clerk and Viewer. Separate checks covered 10 creation URLs, permissions and search. Guest and assignment-only operator were denied company register API access. Temporary users were removed. The UI tests covered selected workflows and access decisions. They did not exercise every mutation with every role. Most browser passes preceded the last lifecycle button changes.

The Frappe site run passed 281 UAE tests and 142 access tests before the final lifecycle changes. The final six focused Python tests passed with mocked framework services, including the new revision test. All three frontend test files passed, including eight compliance tests. TypeScript and Vite passed with the existing bundle-size warning. Ruff passed and the offline Frappe rule scan returned zero findings on 35 files. Re-run the complete site suites after the final changes. The assignment audit exceptions above remain unresolved.

### Follow-up checks for VAT groups and provider retries

- Restrict membership choices to unused UAE companies in the current portfolio. Exercise the picker in English and Arabic at mobile and desktop widths.
- Keep private evidence on repeated downloads. Refuse a changed payload under an existing fiscal UUID. Exercise timeouts and duplicate dispatch locally with a simulated provider.

## Third local verification · 22 December 2026

This run supersedes the pending lifecycle check above. Chromium used the local TaxMate site on port 8001.

| Check | Result and scope |
|---|---|
| Routes and roles | Two passes covered 11 register destinations, provider settings, readiness and 10 creation paths at 1366 and 390 pixels. Owner, two CAs with separate portfolios, Administrator, Manager, Clerk and Viewer completed both passes. The assignment operator and Guest could not list any register. The checks covered routes, overflow, page errors and access. They did not exercise every action on every record. |
| Register controls | Incomplete ESR and Capital Goods submissions returned validation errors and the buttons recovered. Successful ESR submission exposed a stale endpoint when the next action changed to Cancel. After the fix, Owner and CA both submitted, cancelled and amended without reloading. These browser actions used the real Frappe controllers in a rollback transaction. The separate repeatable test in frontend/tests/compliance_lifecycle.py uses simulated responses. |
| VAT groups | A rollback exercise removed one member grant. The group and its linked VAT 201 disappeared from list and document access while unrelated individual returns stayed available. A saved group with an omitted member was refused. The CA could select only the remaining eligible UAE company. Checked the Arabic form in dark mode at 390 and 1440 pixels with simulated language and theme preferences. |
| Claims | Owner uploaded a private file, selected it and saved the draft. The assigned CA reopened and saved the same evidence. Staff had read-only controls. The second CA could not read the attachments. The draft and file were removed. |
| Transfers and plans | A demo transfer invalidated the old session on all 11 list endpoints, the private file and mobile token. Reassignment did not revive a prior job or Flow session. A separate rollback exercise expired the subscription for a demo client. Owner and CA lost register lists, metadata, readiness with and without dates, and UBO attachments. |
| Provider | A simulated timeout and a missing document ID required reconciliation. The authorized retry reused the UUID and a repeat send was refused. Changed payloads and replacement identifiers were refused. A simulated rejection could not be reversed by replay. The file tests covered private deduplication and retention hooks. |

The final checks passed 290 UAE unit tests and 142 access tests. All three frontend test files, TypeScript, Vite and Ruff passed. Vite reported the existing bundle size warning. The Frappe scan ran 47 rules on 40 files with zero findings.

### Local filing and evidence verification on port 8001

- [x] Run both VAT and CT with the assigned accountant and owner alternating preparation and review. Check stale revisions, exports, private acknowledgements, confirmation, cancellation and amendment. The browser lifecycle tests used Frappe controllers inside rollback transactions. A separate VAT run used HTTP through approval and repeat download of three CSV files and a PDF.
- [x] Keep generated workpapers out of the receipt picker and reject them during confirmation. Check formula-like CSV cells and signed amounts. Verify private file cleanup on rollback.
- [x] Check expired subscriptions, revoked group access, foreign company records and staff access to filing actions and private downloads. Exercise Owner, assigned CA, unrelated CA, Administrator, Manager, Clerk and Viewer in Chromium. Exercise Operator and Guest denials over HTTP.
- [x] Check mixed assets, locked periods, duplicate records, claim evidence, reversals, amendments, nominee ownership and dated change history. Verify the notice job against the local inventory. Four overdue records remained open and no cancelled source needed backfill.
- [x] Exercise competing dispatches with two database sessions and simulated provider replies. Check timeout, retry, repeated callbacks and private XML and PDF archives. No external invoice or return was sent.
- [x] Check main menu routes at desktop and phone widths, Arabic layout, reduced motion and keyboard focus. Check the four linked tax screens against the same route and role rules.

### Release checks that local tests cannot establish

- Confirm real sandbox delivery, callback authenticity and recovery after remote acceptance followed by a local transaction failure.
- Have a UAE CA validate atypical registration periods, corrections and posting policies against actual client records. The demo inventory has 30 assignment exceptions outside UAE company rows. Do not infer grants from them.
- Complete manual assistive technology testing and representative production volume tests.
