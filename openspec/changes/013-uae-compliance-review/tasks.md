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
