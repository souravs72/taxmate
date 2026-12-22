# TaxMate UAE implementation plan

**Review draft · 22 December 2026 · No rollout authorized**

A platform operator should be able to open a new client, see exactly what is missing, invite the owner to supply it and activate the correct modules once. A CA switching clients must see only the selected company’s records and permitted actions.

## Decisions agreed with the business

| Decision | Operating rule |
|---|---|
| Client creation | Only the platform team creates the client, assigns the sole CA and controls transfers. A CA can manage many clients. |
| Two setup paths | The platform completes setup and the CA reviews after activation, or the assigned CA completes setup before platform review. Both require platform sign-off before activation. |
| Client access | One primary owner account gets restricted setup access. Beneficial owners are legal records. They receive no login by virtue of ownership. |
| Financial approval | The assigned CA and primary owner can review each other’s work. A person cannot approve their own preparation. Managers approve operations. Members draft. Auditors remain read-only. |
| Commercial terms | Bill each legal company. Keep existing plans and prices. The platform configures modules and add-ons. Trial or paid service starts at activation. |
| Access changes | CAs work across purchased modules only. Keep compliance deadlines visible for external work. Downgrade or nonpayment preserves authorized historical reading and export. |

## Release recommendation

**Deliver a controlled pilot first.** Start with ordinary UAE companies whose registrations, opening balances and first deadlines can be independently reconciled. Keep unsupported cases in tracked external review until specialists sign off. Include one multi-company CA and one unrelated CA in the pilot.

**Approval requested** covers the design, scope and delivery order. Prices, plan contents, provider contracts, migrations and production release each require separate evidence before they take effect.

# Findings that change the design

**Baseline** · TaxMate branch `audit/uae-compliance-v16`, commit `160308d`, Frappe v16, ERPNext and React. The local site on port 8001 is a development sample. Its records do not establish any client's filing obligation or production condition.

| Observed in the review | Required response |
|---|---|
| Seven UAE companies. Five have CA user permissions and six have owner permissions. None have the designated CA or primary owner field populated. No overlapping CA grants were observed in the sample. | Reconcile identity and assignment before enforcement. Do not choose the first permitted user. |
| All seven UAE subscriptions are Trial without a plan. One site-wide subscription references no current company. | Require explicit package mapping, isolate the unmatched row and preserve original trial dates. |
| Seven CT settings records, seven UBO registers, five companies with VAT filing logs and three with CT logs. No VAT registration reviews recorded. | Verify actual coverage, dates and certificates. Record counts alone cannot prove readiness. |
| The owner flow starts with an existing Company. The invite path can add an existing accountant. The assigned-accountant field describes responsibility separately from access. | Replace parallel assignment paths with a single platform-controlled transaction. Protect ordinary Company edits and role changes too. |
| Plans have descriptions and limits. The feature API uses installed apps and role reads. Missing navigation flags default to enabled. | Introduce server-enforced module grants. Hide protected content until the grant response succeeds. |
| Checkout saves the invoice as the last invoice. Activation can treat that same reference as already processed. The payment hook does not require confirmed full settlement in every branch. | Reproduce in isolation. Separate pending orders from settled events. Prove first payment activates exactly once. |
| E-invoice provider, participant and webhook settings are site-wide. Local owner and CA roles have write permission on the settings DocType. | Restrict global configuration immediately during implementation. Require verified company routing before enabling any exchange. |

**Evidence locations** · `taxmate/api/users.py`, `taxmate/api/settings.py`, `frontend/src/lib/nav.ts`, `taxmate/billing/{checkout,payment,trial}.py`, `taxmate/api/tax_settings.py` and `taxmate/uae_e_invoicing/api_classes/base.py`. These are code-review findings, not assertions that a breach or payment loss occurred.

# Client onboarding experience

**Frontend scope** · Add a platform client list, a resumable setup wizard, a restricted owner workspace and a CA review queue. Reuse company settings, forms, private attachments and the ERPNext accounting setup services. Avoid rerunning the site-wide setup wizard for each client.

## The four workspaces

- **Platform team** — Filter by CA, setup path, stage, missing documents, next deadline and pending activation. Start a client, compare duplicates, assign a CA, preview plan rights and see the complete change history.
- **Assigned CA** — See only assigned setup tasks and active clients. Route A creates a post-activation review task. Route B allows editing assigned setup sections and returning missing items to the owner. Neither path allows a CA to activate or transfer clients.
- **Owner before activation** — Use a single-use invitation, verify identity, complete requested details, upload documents, review the summary and attest. No ledger, reports, search, team invitations, Flow or general file access.
- **Owner after activation** — Manage staff within purchased modules, billing and financial approvals. Show next obligations, external work and outstanding CA review separately.

## State transitions and recovery

**Draft → Assigned → Collecting → Ready for platform review → Active.** A reviewer may return a section with a reason. A paused or withdrawn case revokes invitations and stays auditable. Track owner verification, payment and CA review separately so “Active” cannot imply a completed filing.

1. Reserve the legal identity and validate duplicates. Save the review path, assignment, planned package and responsible person. Draft creation starts no trial.
2. Show only applicable steps, required evidence, saved time and owner of the next action. Support save and resume, bilingual labels, autosave conflict recovery and replacement of rejected files.
3. Freeze the reviewed revision. Show a preview of company details, access, deadlines, first billing date and unresolved issues. Reopen affected checks on edits.
4. After platform approval provision once, confirm success and issue receipts. A retry resumes at the failed step. Never invite staff, charge or send documents twice.

**Interaction standard** · Use a step list on desktop and a single-column stepper on mobile. Include keyboard focus, accessible errors, RTL, dark mode and 44 px controls. Snapshot loading, saved, rejected, expired invitation, duplicate company and lost-connection states.

# Onboarding data and evidence

Ask for the minimum data that applies. Mark fields as provided, verified, missing, disputed or not applicable with a reason. Record who verified each item, its effective date, expiry and source. Never collect EmaraTax passwords, bank credentials or one-time codes.

| Step | Capture and verification |
|---|---|
| 1 · Identity | Legal name in English and Arabic as licensed, trade name, legal form, residence, incorporation date and country, emirate, mainland or free zone, authority, registered activities and commercial registration. Match licence and incorporation documents. |
| 2 · Establishments | Registered and operating addresses, postal box, phone, email, branches and branch licences, issue and expiry dates, places of supply, designated-zone evidence and customs registrations. Distinguish branches from separate legal entities. |
| 3 · People | Primary owner login, signatory and authority evidence, directors, shareholders, control chain, effective dates and applicable UBO register. Request identity documents only where needed. Separate legal representatives from staff permissions. |
| 4 · Books | Base currency, fiscal year, first period, accounting basis, chart template, cutover date, opening trial balance, outstanding invoices, inventory, fixed assets, bank and cash accounts, reconciliation date, exchange-rate source and lock date. |
| 5 · Tax | Separate VAT and CT registrations, effective dates, certificates, tax periods, tax agent mandates, group roles, registration tests, prior filings, payments, credits, losses, assessments and missed deadlines. Capture entity-specific regime screens. |
| 6 · Operations | Products, services, sectors, imports and exports, excise goods, invoicing channels, relevant revenues and e-invoice provider. If employing staff, collect establishment and payroll identifiers, WPS coverage, payroll calendar and bank file requirements. |
| 7 · Commercial | Select plan version, add-ons, billing contact, cycle, trial eligibility and effective date. Show inherited permissions, dependencies, usage limits and modules handled externally. |
| 8 · Review | Owner attestation, evidence exceptions, assigned CA, platform approval, opening balance reconciliation and next obligations. Generate a dated handover pack and an itemized follow-up list. |

**Validation** · Block mismatched identities and invalid effective dates. Use verified documents for tax status. Missing registration data must remain unknown. For an existing business require balanced debits and credits, subledger tie-outs and signed cutover. A new business can attest to zero opening balances.

# Roles and company boundaries

**Every action requires** an enabled identity, valid assignment, correct company, lifecycle access, module rights, role permission and document-state checks. Apply Frappe permissions as an additional limit. The most restrictive rule wins. Default to denial on missing or conflicting facts.

| Role | Allowed scope | Boundaries |
|---|---|---|
| Platform operator | Create clients, assign and transfer CAs, configure products, verify setup and activate. | No routine ledger or filing approval. Use dedicated operator roles, MFA and time-limited, logged support access. |
| Assigned CA | Full professional access to purchased modules for assigned companies. Prepare, post, reconcile, adjust, report, export and review owner-prepared filings. | No self-review, client reassignment, plan grants, billing authority or unilateral staff administration. |
| Primary owner | One company. Team, billing, financial decisions, reports and authorized exports. Prepare or review eligible filings. | No CA assignment, cross-company access, platform settings or self-review. |
| Manager | Own company and delegated operational areas. Approve ordinary purchases, sales and stock movements within limits. | Escalate exceptions to owner. No statutory sign-off, bank release, payroll approval or role grants by default. |
| Member | Own company. Enter and edit permitted drafts, attach evidence and submit for review. | No posting, approval, cancellation, bulk export or access to restricted pay and identity data. |
| Auditor | Own company, scoped read-only records and audit history. | No changes. Export requires explicit independent permission. Mask sensitive fields. |

## Assignment and transfer

One current assignment keyed uniquely by company, with dated history. Enforce a single active company for business users. Reject mixed CA and client roles. A CA may hold multiple assignments. Platform-only transfer locks the assignment, verifies its version, closes the old grant and opens the new grant atomically. Synchronize User Permissions and update the display field in the same transaction.

Revoke stale invitations, sessions, cached reports, queued exports and file links. Reassign open tasks and invalidate pending approvals when responsibility changes. Preserve historical attribution. A departing CA retains access only to their remaining clients. No fallback to all companies when a user has zero assignments.

**Group filings** require authorization for every member. If members belong to different CAs, block consolidation inside TaxMate and track external filing. Never widen access through a group relationship.

# Subscription and module access

**Commercial design** · Retain Starter, Retail and Multi-Outlet with their current price records. Add an effective-dated module editor, preview of affected clients and company-specific add-ons. A plan edit creates a new version. Existing contracts move only through a recorded renewal or approved change.

| Proposed module family | Dependency and access rule |
|---|---|
| Core service | Identity, restricted onboarding, company context, support, billing recovery, authorized history and obligation tracking remain available in the appropriate stage. |
| Accounting, sales, purchases, banking | Separate grants. Declare required ledgers and reference data. Permit the minimum linked records needed to complete an enabled operation. |
| Stock, POS, manufacturing, assets | Validate warehouse, outlet, item and posting dependencies. External POSNext access must enforce the same company and licence policy. |
| VAT, CT, excise and customs | Sell preparation and filing tools separately. For unlicensed obligations, allow deadline, responsible person, external status and receipt tracking only. |
| E-invoicing | Require a verified participant, provider and supporting transaction modules. Prevent noncompliant issuance when a required exchange is unavailable. |
| HR, payroll and WPS | Separate employee directory, payroll calculation, approval and bank-file permissions. Limit salary visibility independently. |
| Document capture, Flow and analytics | Enforce scan quotas, report permissions and source module rights. Exclude restricted data from suggestions, summaries and tool calls. |

## Subscription lifecycle

- **Activation** starts the configured trial or paid service once. Require verified settlement for paid access. If approval comes first, keep the client pending payment. Preserve already-paid dates and amounts. Use explicit start-inclusive and end-exclusive timestamps.
- **Upgrade** takes effect after settlement or an authorized commercial grant. Show the price difference before confirmation. A pending order cannot change effective rights. Proposed default for downgrades is the paid term end.
- **Expiry, downgrade or nonpayment** blocks new work, scheduled posting, uploads and submissions in affected modules. Preserve historical read and export within prior scope and current permissions. Never expose a module the client has never purchased.
- **Renewal** restores the same records. Do not restart trials, replay jobs or duplicate invoices. Record cancellations, refunds, failed collections and disputes with an audit trail.

**Before launch** approve a mapping from each existing plan to modules, limits and add-on prices. Enforce seats, outlets and monthly scans with atomic reservations. Reject inconsistent bundles and show which dependency is missing. No automatic repricing or grant based on marketing text.

# Backend and frontend implementation

**Retain the current Frappe site and ERPNext accounting model for the pilot.** Prove tenant isolation before admitting clients. Where a connected application cannot enforce the boundary, disable that integration for the pilot or isolate it on a separate site.

## Data ownership

| Proposed record or extension | Responsibility and constraints |
|---|---|
| Client onboarding case | Private, platform-created draft before Company exists. Immutable case ID, normalized identity, duplicate review, stage, path, version, tasks, reviewer and provisioning key. |
| Assignment and membership | One current CA and primary owner per active company. Unique business-user membership, explicit role, effective dates, history and permission revision. Use existing Company links as controlled projections. |
| Evidence and invitations | Case or company owner, category, private file, hash, verification, expiry, access log and retention class. Store invitation token hashes, scope, expiry and single-use state. |
| Plan version and subscription | Extend TaxMate Plan and Company Subscription. Store module grants, dependencies, add-ons, usage limits, effective periods and separate pending, settlement and reversal events. |
| Compliance profile and obligations | Reference ERPNext Company, existing registers, tax settings and filing logs. Store applicability, external handling, rule version, period, separate deadlines, owner, evidence and exception reason. |
| Provider connection | Company or approved group participant, environment, protected credentials, verified webhook mapping and rotation history. Prevent fallback to another client’s credentials. |

## Enforcement and APIs

1. Build one permission service for user, company, action, module and record. Recheck on every request, document event and job execution. Include company, user and permission revision in caches. Do not switch active company as a side effect of reading a record.
2. Register typed operations in the TaxMate API catalog. Use GET for status, preview and lists. Use POST for drafts, assignment, transfer, invitations, review, activation and plan changes. Require expected revision and request ID for mutations. Return actionable field errors without revealing other clients.
3. Apply checks to standard Frappe APIs, Desk, whitelisted methods, lists, search, links, reports, files, print, exports, notifications, webhooks and jobs. Check both parent and child links. Never trust a client-provided company or role.
4. Deliver one effective permission response to the React shell, route guards, dashboard, forms and Flow. On company change cancel outstanding requests, clear stale results and reload rights. Display a retry state on failure. Test two open tabs.

# UAE compliance operating model

**Coverage follows the business activity and jurisdiction.** A missing subscription must never be interpreted as absence of a legal duty. Give every client an obligation register with applicability, evidence, period, due date, next action, accountable person and execution method.

## From assessment to evidence

1. **Assess** at onboarding, annually and on changes to activity, ownership, revenue, registrations, licences or employee status. Record applicable, exempt, outside scope or unresolved. Require evidence and a review date for exceptions.
2. **Schedule** registration, amendment, deregistration, return, declaration, payment, refund and renewal tasks separately. Use verified periods, effective dates, UAE time and applicable extensions. Never silently assume calendar quarters or apply one holiday rule to every obligation.
3. **Prepare** from submitted, non-cancelled records. Reconcile by company, finance book, currency and period. Preserve source references, adjustments, exchange rates, rule version and a reproducible snapshot. Show each reported amount with drill-down to its source.
4. **Review** through the CA and owner. Require a different reviewer for controlled filings. Editing evidence, ledger totals or eligibility invalidates approval. Handle rejections, deadlines and replacement reviewers without bypassing separation of duties.
5. **Record external action** only with acknowledgement, date, reference and private receipt. Distinguish prepared, approved, transmitted, accepted, rejected, paid and reconciled. An export or successful HTTP response is insufficient evidence of filing.
6. **Correct and retain** through linked amendments, voluntary disclosure assessment, payment differences, penalties, objections and refunds. Keep originals locked and preserve the applicable legal hold and retention period.

## Exception handling

**Hard stop** for cross-company conflicts, missing mandatory registration evidence, unsupported calculations, material reconciliation differences, stale approvals or unverified participants. Block the affected action. Block client activation if no lawful operating path exists.

**External handling** needs an approved responsible person, due date and evidence request. Show it in the CA portfolio and owner calendar. Alert before deadlines, escalate overdue items and log delivery failures. A missed reminder cannot move the legal deadline.

**Rule maintenance** assigns each rule a primary authority, effective interval, superseded version, test cases, reviewer and release date. Have a UAE tax professional approve interpretations and sample computations. Reassess open periods on changes and preserve the basis of closed filings.

# Tax calculations and filing controls

**Existing foundations** include VAT 201 and CT worksheets, registration review, group and exemption controls, adjustment records and filing evidence. Extend these workflows and use the same calculations for returns, dashboards, exports and Flow answers.

| Workstream | Required production scope and proof |
|---|---|
| VAT registration | Assess residence, taxable supplies, qualifying imports, expected supplies and qualifying expenses using the applicable windows. Test mandatory and voluntary boundaries, non-residents, exceptions, group changes, deregistration and effective dates against FTA examples. |
| VAT transactions | Validate tax invoices, simplified invoices, credit notes, supply dates, AED conversion, place of supply, rates, exemptions, exports, imports, designated zones, reverse charge and supply-specific evidence. Reconcile customs statements and import adjustments. |
| VAT return | Tie every VAT 201 box to invoice, customs and GL detail. Verify emirate allocation, blocked recovery, mixed use, annual adjustments, capital goods, bad debt and subsequent receipts. Test group entry, exit, intercompany eliminations and historical corrections. |
| Corporate Tax | Reconcile books to taxable profit, disallowances, exempt income, losses, reliefs, interest, foreign credits and payments. Verify registration, first and irregular periods, elections, related parties, connected persons and transfer pricing disclosures. |
| Specialist CT | Require specialist schedules for free zones, natural persons, permanent establishments, non-resident nexus, exempt entities and investment funds. Complete multi-holding changes, disposal, depreciation, recapture and transitional calculations. |
| Tax groups | Extend the existing audited profit bridge to line-by-line statements, eliminations, unrealized profit, membership changes, transfers, pre-group losses, interest and credits. Reconcile each member and the consolidated return. Enforce a single group calculation where required. |
| DMTT | Screen multinational groups using consolidated revenue history and the relevant fiscal years. Keep complex calculations external until entity scope, exclusions, safe harbours, elections, adjustments and top-up computations have independent validation. |
| Excise and customs | Model goods registration, current units and classification, sweetened-drink evidence, stock movements, designated zones, warehouse roles, imports and exports. Reconcile quantities, customs records, duties, excise and VAT without double counting. |

**Acceptance** · For each supported regime, compare a normal case, a boundary, a reversal and a prior-period correction to independently signed expected values. Require zero unexplained differences at prescribed rounding precision. Fail visibly when evidence is incomplete.

# Other UAE obligations and integrations

## E-invoicing

- Move participant identity, provider configuration, credentials and token caches out of the site-wide client write path. Validate inbound routing by verified participant and document identifiers. Quarantine ambiguous messages.
- Capture cohort, activity, transaction type, buyer capacity, appointment evidence and effective dates. Validate the applicable PINT AE version, invoice and credit note references, self-billing, inbound matching, duplicate handling and reporting acknowledgements.
- Track the [21 December 2026 Ministry of Finance announcement](https://mof.gov.ae/en/news/ministry-of-finance-issues-a-decision-to-introduce-amendments-to-the-electronic-invoicing-system-provisions-to-address-specific-business-scenarios/) on board duties and specified imports. Verify the signed instrument, effective date, agent status, value and clearance conditions before enabling exclusions.
- Complete an accredited provider sandbox exchange. Test timeouts, retries, certificate rotation, outage recovery, delayed callbacks, duplicates, rejected messages and cross-company routing. Preserve source XML, receipts and audit history.

## Entity and people compliance

| Area | Work and release evidence |
|---|---|
| Licensing and ownership | Maintain trade and branch renewals, authority-specific obligations, signatory mandates, shareholders, ownership chains and control-based UBO assessment. Track change notifications and receipts. Verify exceptions by registrar and jurisdiction. |
| Payroll and WPS | Verify applicability, employee and establishment identifiers, wage components, permitted deductions, leave, gratuity and pension applicability. Reconcile payroll to bank, GL and wage file. Test bank validation, rejection, replacement, refund and acknowledgement with the chosen bank. |
| AML and client acceptance | Assess the accounting practice and each client separately for applicable duties. Where in scope, define due diligence, risk, sanctions and PEP screening, periodic refresh and restricted escalation. Keep sensitive reporting outside general company and Flow access. |
| ESR and special cases | Keep historical ESR evidence. Do not create recurring ESR reporting for financial years ending after 31 December 2022. Screen for free-zone, financial-centre, sector, audit and other regulator requirements before claiming coverage. |

**Data protection** · Identify the applicable privacy regime and processing purpose. Restrict document access by purpose, encrypt storage and backups, scan uploads, mask sensitive fields and log downloads. Test retention, deletion, legal holds, data requests, breach response and cross-border processor arrangements.

# Delivery order and ownership

**Planning estimate** · With two full-stack engineers, one QA engineer, part-time product design, operations support and a UAE tax reviewer, allow roughly 12–18 weeks for a limited pilot. This estimate assumes overlapping work and available test data. It excludes tax authority, bank and provider approval lead times. Re-estimate after discovery.

| Phase and lead | Deliverables | Exit condition |
|---|---|---|
| 0 · Baseline, 1–2 weeks. Product, CA and QA | Inventory every route, DocType, API, job, report, document template, export and integration. Classify global, company or group scope. Reproduce billing and isolation risks on a disposable site. | Every entry has a policy owner, module mapping and test case. Approve initial client types and packages. |
| 1 · Isolation, 2–3 weeks. Backend and security | Current assignment, scoped memberships, controlled provider role, transfer, permission service, cache invalidation, client-specific provider boundaries. Lock alternate grant paths. | Two-CA test suite passes including concurrent transfer and previously open sessions. |
| 2 · Commercial controls, 2–3 weeks. Billing and backend | Versioned plans, add-ons, quota enforcement, activation, settlement events, read-only history, entitlements on all entry points. | Realistic sandbox payment lifecycle passes. No trial starts from a draft or status query. |
| 3 · Onboarding, 3–4 weeks. Frontend and backend | Operator list, both setup routes, restricted invitation, document review, ERPNext provisioning, owner confirmation and activation. Start UI work once the Phase 1 contract is stable. | Both paths complete on desktop and mobile. Retrying every step leaves one company and one subscription. |
| 4 · Compliance pilot, 3–5 weeks. CA and engineering | Obligation engine, evidence, external work, supported VAT and CT cases, reconciliations, owner and CA queues. Run alongside onboarding. Start external vendor arrangements in Phase 0. | Signed fixtures, working exception paths and integrations for the selected cohort. |
| 5 · Cutover, 2–3 weeks. QA and operations | Rehearse migration, shadow permissions, restore, pilot and support. | Pilot business and technical sign-off with rollback demonstrated. |

**After pilot** · Deliver sector VAT, specialist CT, complex groups, excise, payroll and accredited integrations in separately approved releases. Move any required feature forward before admitting a client who needs it. No fixed full-platform completion date until external dependencies are known.

# Migration, security and operations

## Existing company migration

1. **Inventory without changes.** Export restricted reconciliation reports for company, legal entity, primary owner, authorized CAs, roles, effective subscription, opening balances, settings and provider IDs. Separate internal, demo, dormant and active clients. Include orphan files, records without company links and duplicated legal identities.
2. **Resolve exceptions.** Match each client to a verified contract, one owner and one CA. Ask the operator to resolve missing or conflicting records. A permission row is a candidate for review. Do not convert it automatically into a commercial or legal assignment.
3. **Add schema first.** Introduce new records and nullable references through idempotent patches. Backfill verified mappings in batches. Preserve historical dates, filed documents, pricing and ledger values. Quarantine unmatched billing rows. Never copy a site-wide credential into every client.
4. **Compare decisions.** Run the new policy in observation mode on an isolated copy, then for approved clients. Explain every difference from existing access. Resolve missing plans explicitly. No new paid access by inference. Block release for unresolved clients.
5. **Activate in cohorts.** Start with internal fixtures, then a small approved pilot, then wider clients. Verify counts, company-level totals and active grants before and after. Keep client invitations and external transmissions disabled during rehearsals.

## Operating controls

- Keep append-only events for assignments, policy changes, attestation, uploads, downloads, reviews, filings and payment transitions. Include actor, target, time, request ID and reason. Exclude secrets and raw identity documents from logs.
- Monitor blocked actions, unassigned clients, stale reviews, deadline jobs, delivery failures, rejected invoices, duplicate payment events and unmatched settlements. Route failures to named on-call teams. Recheck access when a queued task starts and before delivery.
- Rehearse encrypted backup restoration with files, keys and database in a separate environment. Proposed recovery targets are 15 minutes of data loss at most and four hours to restore. Verify them before promising an SLA.
- **Rollback** on any unauthorized disclosure, duplicate charge, incorrect filing total or broken company boundary. Freeze affected writes, revoke sessions and halt outbound jobs. Restore the last safe policy or restricted mode. Reconcile external receipts and payments before replay. Never roll back to wider access or overwrite later ledger entries.

**Deployment** · After approval, use small reviewed branches and PRs to version-16. Deploy only merged Git revisions, run site-specific migrations, build assets and restart workers. Record the deployed commit and smoke-test each cohort. This plan initiates no deployment.

# Acceptance tests and release evidence

**Fixture** · CA A serves clients 1 and 2 on different plans. CA B serves client 3. Each has an owner, manager, member and auditor. Add a restricted invitee, provider operator, disabled user, transferred CA and no-assignment user. Use synthetic documents, sandbox credentials and a controlled clock.

| Test area | Evidence required |
|---|---|
| Isolation | Exercise each role against own, other assigned and unrelated clients. Include lists, counts, direct links, standard APIs, links, child rows, private files, print, exports, reports, Flow, mobile and jobs. No unauthorized data, existence hints or actions. |
| Transfer | Race two transfers and concurrent approvals. Exactly one assignment survives. Previous tabs, tokens, cached search, scheduled jobs and download attempts cannot expose the transferred company. Other assignments still work. |
| Onboarding | Test both routes, duplicate licences, partial saves, invalid dates, expired and reused invites, owner replacement, double activation, worker failure and resumable provisioning. Verify restricted users cannot reach general business records. |
| Commercial | Test every plan with and without add-ons, paid and unpaid orders, partial allocations, duplicate and delayed callbacks, refund, renewal, expiry, mixed-plan switching and simultaneous quota use. One verified settlement causes one service period. |
| Compliance | Trace every total to sources and signed expected results. Test rejected evidence, two-person review, stale changes, tax groups with different CAs, corrections, external filing status, receipts and payment. No silent zero or unearned completion status. |
| UX and resilience | Compare screenshots at 390, 768 and 1440 px in English and Arabic, light and dark. Test keyboard, contrast, mobile touch, slow responses, reload, back navigation and overlapping saves. Provide before and after evidence. |

## Release gates

- All pure tax, date and permission decision functions have 100% line and branch coverage. Run targeted and full Frappe suites on a disposable site, frontend tests, TypeScript, production build, lint, Frappe Semgrep and migration replay. Record exact results.
- Verify the built release on port 8001 with approved local test users, then staging. Use a representative load test with agreed client volumes. Proposed p95 targets are two seconds for lists and three seconds for draft saves excluding file transfer.
- No open critical or major defects in enabled workflows. Product signs off usability, security signs off isolation, finance signs off settlement, the UAE tax reviewer signs off each enabled regime and operations signs off recovery. A blocked workflow stays disabled.

# Regulatory references and review checklist

**As reviewed on 22 December 2026.** Use these primary sources to seed the rule register. Check the operative text, amendments, dates, regulator and applicable jurisdiction before each release. This document is an implementation proposal and does not certify individual client eligibility.

## Official sources

| Area | Primary sources and application |
|---|---|
| Registration and VAT | [FTA Corporate Tax registration](https://www.tax.gov.ae/en/services/corporate.tax.registration.aspx), [VAT registration](https://www.tax.gov.ae/en/services/vat.registration.aspx) and [VAT returns and payments](https://tax.gov.ae/en/taxes/genericcontent/filing.vat.returns.and.making.payments.aspx). Determine required evidence, registration basis and filing calendar. |
| CT and groups | [Corporate Tax Law](https://mof.gov.ae/wp-content/uploads/2026/01/Federal-Decree-Law-No.-47-of-2022-and-its-amendments-en-v13.1.26.pdf), [FTA group accounts decision](https://tax.gov.ae/Datafolder/Files/Legislation/2025/FTA-Decision-No-7-of-2025-for-publishing.pdf) and [DMTT](https://mof.gov.ae/en/public-finance/tax/top-up-tax/). Separate standard and specialist cases. |
| Exemptions and funds | [FTA return guide](https://www.tax.gov.ae/Datafolder/Files/Guides/CT/CT-Returns-EN-11-11-2024.pdf), [Cabinet Decision 34](https://tax.gov.ae/datafolder/Files/Legislation/2025/Cabinet-Decision-No-34-of-2025-0On-Qualifying-Investment-Funds-and-Qualifying-Limited-Partnerships.pdf) and [REIT exception](https://mof.gov.ae/wp-content/uploads/2025/05/Ministerial-Decision-No.-96-of-2025-on-Conditions-to-Exempt-Certain-Real-Estate-Investment-Trusts-from-Corporate-Tax.pdf). Verify fund and investor treatments independently. |
| Electronic invoicing | [Implementation decision](https://mof.gov.ae/wp-content/uploads/2026/05/Ministerial-Resolution-No.-66-of-2026-Amending-Certain-Provisions-of-Ministerial-Resolution-No.-244-of-2025-Regarding-the-Implementation-of-the-Electronic-Invoicing-System-En-20260514.pdf) and [December amendments](https://mof.gov.ae/en/news/ministry-of-finance-issues-a-decision-to-introduce-amendments-to-the-electronic-invoicing-system-provisions-to-address-specific-business-scenarios/). Verify appointment dates, scope, exceptions and effective dates before enabling transactions. |
| Other obligations | [Excise](https://tax.gov.ae/en/taxes/excise.tax/excise.tax.topics/mechanism.for.registering.excise.aspx), [beneficial ownership](https://www.moet.gov.ae/documents/20121/0/Cabinet%2BDecision%2B109-2023%2BEnglish%2BVersion%2BPDF%2B%281%29.pdf/128ab88a-0b1c-6d11-f22b-40a8401f54a4?t=1716449955608), [ESR](https://mof.gov.ae/en/news/ministry-of-finance-announces-amendment-to-cabinet-decision-on-economic-substance-requirements/) and [wage protection](https://www.mohre.gov.ae/assets/download/3ab2b49e/Ministerial%20Resolution%20No.%200340%20of%202026.pdf.aspx). Confirm client-specific applicability and authority requirements. |
| Privacy and practice risk | [Personal data protection](https://uaelegislation.gov.ae/en/legislations/1972/download) and [DNFBP guidance](https://www.moet.gov.ae/documents/20121/469920/AMLCFT%2BGuidance%2Bfor%2BDNFBPs.pdf/0557c726-d8a7-ea63-594b-10110e300dc8). Check current AML legislation, supervisory requirements and separate free-zone regimes with counsel before enabling sensitive workflows. |

## Review before committing to a build

1. **Pilot boundary** — Accept the ordinary-company pilot and specialist external handling, or identify a mandatory first-cohort sector.
2. **Commercial catalogue** — Confirm which modules and quotas belong in each existing tier, add-on pricing, trial duration and downgrade timing. The plan preserves current pricing until a separate decision.
3. **Operational authority** — Nominate the platform approver, UAE tax reviewer, security reviewer and support owner. Agree manager approval limits and evidence required for exceptions.

**First deliverable after approval** · A route-by-route control matrix, a read-only migration exception report and repeatable two-CA isolation tests. No client records, payments or invitations change in that step.
