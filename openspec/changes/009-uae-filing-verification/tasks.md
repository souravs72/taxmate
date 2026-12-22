# Production checks on 22 December 2026

The [previous release checklist](../008-uae-compliance/tasks.md) still applies outside the cases covered here. No government filing, provider transmission or production deployment was performed.

## Verified changes

- [x] Apply [FTA CTGFSI1, section 8.3](https://tax.gov.ae/Datafolder/Files/Guides/CT/Taxation%20of%20Foreign%20Source%20Income%20-%20EN%20-%2016%2011%202023.pdf). Use the lower of eligible tax paid and the weighted UAE tax attributable to each net foreign income source. Keep the aggregate claim within tax due. A practitioner must still establish taxability, linked costs, conversion to AED, treaty restrictions and supporting evidence. Specialist regimes remain outside the standard resident calculation.
- [x] Reproduce examples 10 and 12 in unit tests. For example 12, AED 600,000 taxable income yields AED 20,250 before credits. The two sources support AED 1,000 and AED 16,875. The worksheet and export checks produced AED 2,375 payable. A change to source evidence revoked approval. Positive CT tests used synthetic registration and ledger inputs in a local rollback transaction.
- [x] Use the [MoF electronic invoicing guidelines, sections 18.1–18.3](https://mof.gov.ae/wp-content/uploads/2026/10/UAE-Electronic-Invoicing-Guidelines_En.pdf) and the [PINT AE 1.0.5 seller TIN rule](https://docs.peppol.eu/poac/ae/v1.0.5/pint-ae/trn-invoice/rule/ibr-148-ae/). For domestic commercial sales by a non-VAT seller, configure the Company TIN and matching endpoint. Check buyer registration, tax amounts and document type. Keep [VAT registrations](https://docs.peppol.eu/poac/ae/v1.0.5/pint-ae/trn-invoice/rule/ibr-132-ae/) separate. Confirmed unique and ambiguous supplier matching and duplicate buyer rejection locally.
- [x] Rehearse a [representative VAT group return](https://tax.gov.ae/-/media/Files/EN/PDF/Guides/Tax-Groups-Guide.pdf) using a temporary submitted group over two companies. Independently sum member VAT and submitted customs VAT. Confirm denial for a user without access to both companies. Test invoice exclusions separately. Roll back the group and draft.
- [x] Hold a draft row lock in one database session and attempt stale confirmation in a second session. Verify rejection on release for both VAT and CT. Concurrent successful submissions and provider retries remain separate tests.

## Verification scope

The local Frappe site received targeted schema reloads. Direct UAE unittest classes ran 258 cases. Another 13 site checks passed. The pure foreign credit helper had 100% line and branch coverage. Both frontend test files passed and the production build completed with a bundle size warning. Chromium on port 8001 checked mobile form width, source insertion and removal, generation disabled for pending edits and missing CT registration. Ruff and Frappe Semgrep passed. The local rollback and browser harnesses were temporary. The full disposable-site migration and integration suite remains open.

## Release dependencies

- [ ] Verify actual registration histories and the historic VAT exception with certificates and original filings. Obtain approved schedules and review the official holiday list.
- [ ] Complete specialist CT, sector reverse charge, recovery and exchange-rate cases from the earlier checklist. Confirm overlapping periods, intra-group postings on both ledgers and changes in group membership with realistic historical data.
- [ ] Validate complete PINT AE documents, self-billing and inbound routing with the accredited service provider. Obtain sandbox receipts and test recovery after failure. Verify payroll provider files, retention and restore procedures and jurisdiction-specific AML obligations.
