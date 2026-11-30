# Tasks Checklist: 001 - Banking, Employee Management & UAE WPS Parity

## Phase 1: Accounts & Banking Hardening
- [x] Apply Ship 11 Banking Bundle (`BankList`, `BankDetail`, `BankForm`, reworked `BankAccountForm`).
- [x] Fix Frappe RBAC permissions on `Bank` for `TaxMate Owner` and `TaxMate Accountant`.
- [x] Add `is_credit_card` support to `BankAccountForm.tsx` and `BankAccountDetail.tsx`.
- [x] Add WPS settings card to `CompanySettings.tsx` (`wps_enabled`, `mohre_establishment_id`, `default_wps_bank_account`).
- [x] Add i18n keys for `ba.creditCard`, `cs.wpsTitle`, etc. in English and Arabic.

## Phase 2: Backend Cataloging, Scoping & Permissions
- [x] Update `taxmate/api/__init__.py`: Add HRMS and WPS DocTypes to `_CORE_MASTERS`.
- [x] Update `taxmate/search.py`: Add DocTypes to `ALLOWED_SEARCH_DOCTYPES`.
- [x] Update `taxmate/setup/company_fields.py`: Add HRMS and WPS DocTypes to `SOFT_CUSTOM_COMPANY`.
- [x] Update `taxmate/setup/spa_roles.py`: Add DocTypes to `VIEWER_READ_DOCTYPES` and `_SPA_BOOKS`.
- [x] Execute `ensure_spa_roles()` via bench to synchronize Custom DocPerms.

## Phase 3: Navigation, Routing & i18n
- [x] Update `frontend/src/lib/nav.ts`: Add `Employees` section and `UAE WPS & Payroll` section.
- [x] Update `frontend/src/components/navIcons.tsx`: Add SVG icons for all new routes.
- [x] Update `frontend/src/lib/frappe.ts`: Add `DT.*` constants for HRMS and WPS DocTypes.
- [x] Update `frontend/src/i18n/strings.ts`: Add English and Arabic translations for all navigation items, form fields, and screen headers.
- [x] Update `frontend/src/App.tsx`: Register routes for Employee & WPS screens.

## Phase 4: UI Screens & Modules
- [x] `EmployeeList.tsx`, `EmployeeDetail.tsx`, `EmployeeForm.tsx`.
- [x] Master screens for `Department`, `Designation`, `Branch`, `LeaveApplication`, `Attendance`.
- [x] Payroll & WPS screens: `PayrollEntryList`, `SalarySlipList`, `WPSSalaryFileList`, `WPSSalaryFileDetail`, `WPSAgentList`.

## Phase 5: Verification & Quality Gate
- [x] Run `ruff check` on all modified Python files.
- [x] Run `npm run build` in `frontend/` (TypeScript checks + Vite build).
- [x] Run Python test suite (`test_banking.py`).
- [x] Clear bench site cache.
