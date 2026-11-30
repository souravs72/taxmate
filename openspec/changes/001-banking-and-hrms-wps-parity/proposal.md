# Change Proposal: 001 - Banking, Employee Management & UAE WPS Parity

## 1. Problem Statement
The TaxMate SPA has rich support for UAE VAT, Corporate Tax, Sales, Invoicing, and Stock, but had significant gaps in:
1. **Accounts & Banking**: Lack of direct `Bank` master management, missing `is_credit_card` flag on `Bank Account`, lack of company WPS configuration inside `CompanySettings.tsx`.
2. **Employee Management**: No dedicated sidebar section or mapped screens for `Employee`, `Department`, `Designation`, `Branch`, `Leave Application`, or `Attendance`.
3. **UAE WPS & Payroll**: UAE business operations must comply with MOHRE Wage Protection System rules. Without native WPS screens in TaxMate, accountants are forced back into Desk to fetch payroll entries and generate SIF files.

## 2. Proposed Changes
- Complete all remaining Banking & Accounts capabilities.
- Unblock, catalogue, and permission all HRMS and UAE WPS DocTypes in `taxmate/api/__init__.py`, `taxmate/search.py`, `taxmate/setup/company_fields.py`, and `taxmate/setup/spa_roles.py`.
- Introduce two dedicated sidebar sections in `nav.ts`:
  - `Employees` (HR management).
  - `UAE WPS & Payroll` (Payroll & MOHRE compliance).
- Build and harden frontend screens with full bilingual support (English & Arabic), responsive layout, and WCAG AA contrast.
- Ensure 100% test passing and clean build verification.
