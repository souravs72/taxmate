# UAE compliance verification, 22 December 2026

The [original review](../../../docs/uae-compliance-audit-2026-12-21.md) remains the release checklist. These changes support local preparation and recording of external evidence. Production approval remains open.

## Implemented controls

- [x] Capture the separate [Corporate Tax registration](https://tax.gov.ae/Datafolder/Files/Guides/CT/CT%20Registration%20of%20Juridical%20Persons%20-%20EN%20-%2030%2008%202023%20final.pdf), evidence reference, validity dates and classification. Suppress unverified draft amounts and keep historical submissions intact.
- [x] Check the period, statutory bands, losses and credits. Apply the [Small Business Relief extension](https://mof.gov.ae/en/news/ministry-of-finance-announces-extension-of-small-business-relief-for-corporate-tax-purposes-until-31-december-2029/) through 2029 with history and exclusion checks. Require reviewed [free zone](https://tax.gov.ae/datafolder/Files/Guides/CT/Free%20Zone%20Persons%20-%2020%2005%202024%20final%20for%20GCD.pdf) eligibility and attribution. Screen for [domestic minimum top-up tax](https://mof.gov.ae/en/public-finance/tax/top-up-tax/).
- [x] Add [VAT registration](https://tax.gov.ae/en/services/vat.registration.aspx) screening, signed credits and refunds, recovery limits, [annual apportionment](https://tax.gov.ae/Datafolder/Files/Pdf/2023/Input%20Tax%20Apportionment%20Guide%20-%20EN%20-%2016%2006%202023.pdf), bad debt evidence, group membership windows and internal invoice exclusions. Reject unsupported accounting currencies.
- [x] Revise electronic invoice classification, issuance timing, contingency handling and retry checks against [MD 197 of 2026](https://mof.gov.ae/wp-content/uploads/2026/10/Ministerial-Decision-No.-197-of-2026-%E2%80%93-Amending-Certain-Provisions-of-Ministerial-Decision-No.-243-of-2025-on-the-Electronic-Invoicing-System_En.pdf). Add [drink excise tiers](https://tax.gov.ae/en/content/calculating.excise.tax.according.aspx) and update ESR and UBO controls.
- [x] Separate preparation, independent review, export and recording an external filing. Check company, permissions and source figures. Preserve payment evidence and require a correction reference.

## Local verification

The site on port 8001 received targeted DocType reloads and custom fields. The checks used a local Frappe context and rollback for transaction tests. Temporary scripts were outside the repository. The full bench integration suite remains outstanding.

- Ran 253 direct unittest cases in UAE test modules and 13 additional site checks. The frontend test command passed two test files and the production build passed with a bundle size warning. Ruff and the Frappe Semgrep scan reported no findings on scanned changes.
- Opened CT settings, CT and VAT lists and detail pages, registration and excise entry in Chromium. Verified the missing CT registration message and checked both filing forms at 390 pixels.
- Exercised two users on CT and VAT drafts. Rejected self-review, missing evidence, changed figures, unauthorized correction and deletion of the supporting private file. Verified settlement persistence within the transaction and rolled back. Used synthetic CT settings for positive cases. Checked CSV contents and private export flags with file writes stubbed. Checked rendered CT print HTML separately.
- Replayed eight VAT records. Six matched. One draft had stored recoveries above posted VAT on 280 purchases. The per-invoice cap explains the AED 5 difference. Verify the invoices before regenerating. One historical return failed current TRN validation. All three CT drafts require registration evidence. The prior CT variance remains pending reconciliation against certified inputs.
- Excluded one sale and one purchase independently. The net VAT movement matched each invoice. A synthetic annual adjustment reduced input VAT by AED 70 and increased net VAT by the same amount. Checked a registration threshold crossing, drink excise, contingency closure and cross-company report denial.

## Release work still open

- [ ] Obtain registration certificates, registration history, the official holiday calendar and approved eligibility schedules. Configure taxmate_uae_holiday_list and verify coverage by year. Reconcile exceptions against signed returns and original source documents.
- [ ] Obtain practitioner approval for specialist persons, CT groups, exemptions, free zone attribution, top-up tax, transfer pricing, interest, loss and foreign credit schedules. Screening and manual evidence do not calculate all of these regimes.
- [ ] Validate real group periods, partial recovery, subsequent bad debt collections, sector reverse charges, exchange rates and historical corrections. Exercise concurrent submissions, complete Desk and web journeys, archive retention and restoration on an isolated migrated site.
- [ ] Validate PINT-AE including non-VAT sellers and complete an accredited provider sandbox exchange with outage and recovery evidence. Verify payroll files with a bank or provider and assess applicable AML and sector controls separately.

For a local rehearsal, choose the company, complete settings and save reviewed inputs. Generate the worksheet and reconcile the export. Have a second authorized user review the saved version. Record an external filing only after obtaining its actual reference, date and private receipt. Record payment or refund separately. No regulator or provider submission was made during testing.
