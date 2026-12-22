# Delivery sequence

1. **P0, engineering and CA.** Stabilize record identity and actions before visual refinements. Pin company, validate dynamic links, prevent invalid retry, enforce immutable provider state. Test with synthetic fixtures and no external traffic.
2. **P1, frontend and QA.** Make the filing title and period the visual starting point. Use one primary action and quieter links. Keep overdue text readable without color. Use the existing design tokens and accessible controls. Ensure filtered and genuinely empty lists differ. Redirect blocked users to a useful task.
3. **P1, compliance engineering.** Trace every form through creation, saved detail, correction, cancellation and linked report. Treat child tables, attachments, stale revisions and maker-checker restrictions as separate cases. Verify that approval never implies authority acceptance. Reconcile amounts with posted source documents.
4. **P2, design and accessibility.** Group the menu into returns, registers, adjustments and administration after validating common routes with users. Keep current URLs. Remove repeated company labels where context is already visible. Give compact rows enough room for meaningful labels, touch and focus. Prefer no decorative motion. If transitions aid orientation, scope them to the component and honor reduced motion.
5. **Release, QA and platform.** Record role, company, filters and expected server state per action. Test Owner, both CAs, Manager, Member, Viewer, platform, assignment operator and Guest. Repeat after transfer, on expired subscriptions and with stale tabs. Test English and Arabic, light and dark, keyboard, 390/768/1440 widths, slow requests, duplicate clicks, empty, failed and populated data. Require 4.5:1 text contrast, 44px targets, no lost fields, no cross-client reads, and no duplicate dispatch. Capture before and after screenshots. Run site tests, Ruff, Frappe Semgrep, frontend tests and production build. Roll back via Git and recheck any in-flight transmissions with the provider before retry.

Dependencies include a sandbox provider, client-specific credentials policy and regulatory review of filing periods and figures. Keep open items separate from verified fixes. Do not use real filings for UI acceptance.

### VAT group access after a portfolio transfer

A representative may see a group and its linked VAT 201 returns only while every
member belongs to the user's current portfolio. Apply this on list, count and
document access, including saved membership before edits. Preserve individual
returns and platform oversight. Verify with a temporary group, a change in
member access, a stale document and an unrelated return within a rollback.

### Evidence and register actions

Check entitlement at each UAE attachment request. Keep provider log attachments read-only in the client and preserve the original files through Frappe retention hooks. A saved bad-debt claim may select evidence only from its own private files. Draft saving stays available before evidence is complete. Test consecutive workflow actions in one browser tab to catch stale RPC bindings.
