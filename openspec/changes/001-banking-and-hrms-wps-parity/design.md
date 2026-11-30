# Technical Design: 001 - Banking, Employee Management & UAE WPS Parity

## 1. Architecture & API Design

### 1.1 Backend Cataloging & Permission Pipeline
- Update `taxmate/api/__init__.py`:
  - Add to `_CORE_MASTERS`:
    - Organization: `Department`, `Designation`, `Branch`, `Employment Type`, `Employee Grade`
    - Leaves & Attendance: `Leave Type`, `Leave Allocation`, `Leave Application`, `Attendance`, `Employee Advance`
    - Payroll: `Salary Component`, `Salary Structure`, `Salary Structure Assignment`, `Payroll Entry`, `Salary Slip`, `Additional Salary`
    - UAE WPS: `WPS Salary File`, `WPS File Format`, `WPS Employee Exclusion`, `WPS Bank Response`, `WPS Refund Request`
- Update `taxmate/search.py`:
  - Add newly catalogued DocTypes to `ALLOWED_SEARCH_DOCTYPES`.
  - Ensure none are trapped in `DENIED_SEARCH_DOCTYPES`.
- Update `taxmate/setup/company_fields.py`:
  - Add shared/organization DocTypes to `SOFT_CUSTOM_COMPANY`: `Department`, `Designation`, `Branch`, `Employment Type`, `Employee Grade`, `Leave Type`, `Salary Component`, `Salary Structure`, `WPS File Format`.
- Update `taxmate/setup/spa_roles.py`:
  - Add to `_SPA_BOOKS` and `VIEWER_READ_DOCTYPES`.
  - Run `ensure_spa_roles()` to generate Custom DocPerm rows.

### 1.2 Frontend Component Architecture
- **Bank & Bank Account**:
  - Add `is_credit_card` to `BankAccountForm.tsx` & `BankAccountDetail.tsx`.
  - Add WPS fields to `CompanySettings.tsx`: `wps_enabled`, `mohre_establishment_id`, `default_wps_bank_account`.
- **Navigation & Routing**:
  - `frontend/src/lib/nav.ts`:
    - Section: `nav.employees` -> `/employees`, `/departments`, `/designations`, `/branches`, `/leave-applications`, `/attendances`
    - Section: `nav.wpsPayroll` -> `/payroll-entries`, `/salary-slips`, `/salary-structures`, `/salary-components`, `/wps-salary-files`, `/wps-agents`, `/wps-refund-requests` (gated by `enable_wps`)
  - `frontend/src/components/navIcons.tsx`: Icons mapped for each route.
  - `frontend/src/i18n/strings.ts`: English & Arabic translations.
  - `frontend/src/App.tsx`: Route registrations.

## 2. Verification Gates
1. Unit test suite: `taxmate.tests.test_banking` passes 100%.
2. Python lint: `ruff check` on all modified Python files passes with 0 errors.
3. React build: `npm run build` succeeds with zero TypeScript errors.
