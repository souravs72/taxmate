# TaxMate Technical Stack & Architecture

## 1. System Overview
TaxMate is an enterprise-grade ERPNext Single Page Application (SPA) tailored for the United Arab Emirates (UAE) market, providing localized compliance (FTA VAT 201, Corporate Tax, ESR, UBO, E-Invoicing) along with core operational modules (Invoicing, Banking, Inventory, Employee Management, and UAE WPS Payroll).

The system consists of:
- **Backend**: Frappe Framework v16, MariaDB, Python 3.12, Redis caching & background worker queue.
- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS, `@tanstack/react-query` / `frappe-react-sdk`.
- **Ecosystem Apps**:
  - `frappe`: Web framework, ORM, DocType metadata, RBAC, authentication.
  - `erpnext`: Accounting, Banking, Stock, CRM, Buying, Selling, Assets.
  - `hrms`: HR and Payroll engine (Employee, Leaves, Attendance, Salary Structure, Payroll Entry, Salary Slip).
  - `uae_wps`: UAE Wage Protection System compliance (MOHRE SIF generation, WPS Agent routing, bank responses, refund requests).
  - `taxmate`: UAE localization, SPA bundle, unified API catalog, tenant isolation, and custom VAT rules.

---

## 2. Architectural Constraints

### 2.1 Backend Protocol & API Specification
1. **Catalog Whitelist**:
   - The SPA only accesses DocTypes enumerated in `catalog_doctypes()` (`taxmate.api._CORE_MASTERS` + `GLOBAL_SEARCH_DOCTYPES`).
   - Unauthorized DocType access is rejected with `frappe.PermissionError`.
2. **Standard Method Signature**:
   - Every `@frappe.whitelist()` endpoint must define explicit HTTP methods (`methods=["GET"]` or `methods=["POST"]`) and parameter type annotations.
   - Zero-I/O pure logic isolation: All financial calculations, MOHRE wage compliance percentages, SIF string formatting, and IBAN validations must be isolated in pure Python functions with 100% test coverage.
3. **Multi-Tenant Company Scoping**:
   - All read/write operations must respect active company scoping defined in `taxmate.setup.company_fields`.
   - Strict company-scoped DocTypes (`Employee`, `Payroll Entry`, `Salary Slip`, `Bank Account`) must filter strictly on the active company.
   - Shared/catalog DocTypes (`Department`, `Designation`, `Branch`, `Bank`, `Salary Component`) use soft scoping (`SOFT_CUSTOM_COMPANY`).
4. **Role-Based Access Control (RBAC)**:
   - TaxMate defines 4 SPA Marker Roles: `TaxMate Owner`, `TaxMate Accountant`, `TaxMate Accounts User` (clerk), and `TaxMate Auditor` (viewer).
   - Permissions are synchronized via `taxmate.setup.spa_roles.ensure_spa_roles()`.

### 2.2 Frontend Architecture (Vercel & Anthropic Standards)
1. **Performance & Data Fetching**:
   - Eliminating waterfalls: Independent queries must be fetched concurrently via `Promise.all` or SWR parallel fetching.
   - Request deduplication: Cache key stability using `useFrappeGetCall` and SWR.
   - Bundle size: Barrel-free static imports for components, icons, and utilities.
2. **Accessibility (WCAG 2.1 AA)**:
   - Minimum contrast ratio 4.5:1 for body copy and 3:1 for large text/icons.
   - All interactive touch targets must be at least 44×44px with 8px spacing.
   - Semantic ARIA labels on all icon-only buttons and form controls.
3. **Responsive & RTL (Arabic) Support**:
   - Zero horizontal scroll at 393px mobile breakpoint.
   - Full bilingual support (English and Arabic) with bidirectional typography (`dir="ltr"` on IBANs, SWIFT codes, currency amounts, and phone numbers).
4. **State & Form Handling**:
   - Controlled forms with immutable state updates.
   - Immediate feedback and clean error banner rendering with `ErrorBox`.

---

## 3. Database Models & Schema Specifications

### 3.1 Domain 1: Accounts & Banking
- **`Bank`**: Bank Name (`bank_name`), SWIFT code (`swift_number`), Website (`website`).
- **`Bank Account`**:
  - Identity: `account_name`, `company` (Link to `Company`), `is_company_account` (0/1), `is_default` (0/1), `is_credit_card` (0/1), `disabled` (0/1).
  - GL Mapping: `account` (Link to `Account`, filtered by `account_type == "Bank"`, `company == form.company`, `is_group == 0`).
  - Banking Details: `bank` (Link to `Bank`), `iban` (Data, formatted AE+21 digits), `bank_account_no` (Data), `branch_code` (Data), `account_type` (Data).
  - Ownership: `party_type` (Select: Customer, Supplier, Employee, Shareholder), `party` (Dynamic Link).
  - UAE WPS Integration: `wps_agent` (Link to `WPS Agent`, filtered by `is_active == 1`).
- **`Company` (Banking & WPS Fields)**:
  - `default_bank_account` (Link to `Bank Account`).
  - `wps_enabled` (Check).
  - `mohre_establishment_id` (Data).
  - `default_wps_bank_account` (Link to `Bank Account`).

### 3.2 Domain 2: Employee Management (HR)
- **`Employee`**:
  - Identity & Status: `first_name`, `middle_name`, `last_name`, `employee_name`, `gender`, `date_of_birth`, `status` (Active, Inactive, Suspended, Left).
  - Organization: `company`, `department` (Link), `designation` (Link), `branch` (Link), `employment_type` (Link), `grade` (Link), `reports_to` (Link).
  - Dates: `date_of_joining`, `relieving_date`, `contract_end_date`.
  - Banking & Salary: `salary_mode`, `bank_name`, `bank_ac_no`, `iban`, `payroll_cost_center`.
  - UAE WPS Fields: `mohre_person_id` (Data), `wps_eligible` (Check), `wps_agent` (Link to `WPS Agent`).
  - Attendance & Leaves: `holiday_list`, `default_shift`, `attendance_device_id`.
  - Contacts & Documents: `cell_number`, `personal_email`, `company_email`, `passport_number`.
- **Organizational Masters**: `Department`, `Designation`, `Branch`, `Employment Type`, `Employee Grade`.
- **Leave & Attendance**: `Holiday List`, `Leave Type`, `Leave Allocation`, `Leave Application`, `Attendance`.

### 3.3 Domain 3: UAE WPS & Payroll
- **`Salary Component`**: Component Name, Type (Earning / Deduction), `wps_salary_category` (Fixed / Variable / Excluded), `wps_evp_component`.
- **`Salary Structure` & `Salary Structure Assignment`**: Base wage, allowance components, employee mapping, effective date.
- **`Payroll Entry`**: Period start/end dates, company, currency, payment account, cost center.
- **`Salary Slip`**: Gross pay, earnings table, deductions table, net pay, payment status.
- **`WPS Salary File`**:
  - File Header: `company`, `payroll_entry`, `salary_month`, `currency`, `status` (Draft, Validated, Generated, Sent to Bank, Accepted, Rejected).
  - Bank Routing: `employer_bank_account`, `wps_agent`, `wps_file_format`.
  - Financial Aggregates: `total_employees`, `total_fixed_salary`, `total_variable_salary`, `total_salary`.
  - Compliance Engine: `due_date`, `wages_due`, `wages_in_file`, `percent_of_wages_due` (>=90% target), `employees_below_85`.
  - SIF Artifact: `sif_file` (Attachment), `file_name`, `file_hash`, `generated_at`, `generated_by`.
  - Child Tables: `WPS Salary File Employee` (EDR records), `WPS Salary File Omission` (omitted employee reasons).
