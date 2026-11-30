# Specification: UAE WPS & Payroll

## 1. Scope & Purpose
Defines baseline capabilities for running payroll and generating compliant UAE Wage Protection System (WPS) salary files according to MOHRE and UAE Central Bank mandates.

## 2. Baseline Capabilities

### 2.1 Payroll Architecture (HRMS)
- **Salary Component**:
  - Earning vs Deduction classifications.
  - GL Account linkages per company.
  - UAE WPS Categorization: `wps_salary_category` (`Fixed`, `Variable`, `Excluded`).
  - EVP Allowance classification: `wps_evp_component` (Housing, Conveyance, Medical, Overtime, Leave Encashment).
- **Salary Structure & Assignment**: Base pay rules, recurring allowances, tax/pension exemptions.
- **Payroll Entry**: Bulk generation and submission of monthly `Salary Slip` documents.
- **Salary Slip**: Line-item breakdown of basic salary, allowances, and statutory deductions.

### 2.2 UAE Wage Protection System (`uae_wps`)
- **WPS Agent**: Financial institutions, banks, or exchange houses authorized by CBUAE/MOHRE with routing codes.
- **WPS File Format**: SIF (Salary Information File) layout specification (Standard SIF, EVP enhanced).
- **WPS Salary File**:
  - Generation lifecycle: `Draft` -> `Validated` -> `Generated` (SIF generated & document submitted) -> `Sent to Bank` -> `Accepted` / `Rejected`.
  - Actions:
    - `fetch_salary_slips`: Ingests submitted slips from `Payroll Entry`, populates employee EDR records, identifies omissions.
    - `generate_sif`: Validates employer/employee IBANs, calculates SHA-256 hash, builds `.SIF` attachment file.
    - `mark_as_sent_to_bank`: Flags transmission to the disbursing bank.
  - MOHRE Compliance Analytics:
    - Wages due vs Wages in file comparison.
    - Percentage of wages paid (MOHRE requires at least 80% to 90% compliance to prevent employer penalties).
    - Employees earning below 85% of standard wage flag.
- **WPS Employee Exclusion**: Exemption tracking for workers on unpaid leave, probations, or judicial disputes.
- **WPS Bank Response & Refund Request**: Reconciliation of bank ACK files and refund processing for rejected salary dispatches.
