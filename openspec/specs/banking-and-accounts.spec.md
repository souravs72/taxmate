# Specification: Banking and Accounts Management

## 1. Scope & Purpose
Defines baseline capabilities for banking operations inside TaxMate SPA, aligning ERPNext's standard banking engine with UAE banking standards and the UAE Wage Protection System (`uae_wps`).

## 2. Baseline Capabilities

### 2.1 Bank Master (`Bank`)
- CRUD operations for financial institutions operating in the UAE and internationally.
- Fields: `bank_name` (immutable document ID), `swift_number` (8 or 11 character BIC/SWIFT code), `website`.
- Linked views: Must display all linked `Bank Account` records directly on the Bank detail view.

### 2.2 Bank Account (`Bank Account`)
- Creation and maintenance of both Company-owned bank accounts and third-party bank accounts (Employees, Suppliers, Customers).
- Fields:
  - `account_name`: Human-readable identifier.
  - `bank`: Link to `Bank`.
  - `account`: Link to Chart of Accounts (`Account`), strictly filtered to `account_type == "Bank"`, `company == form.company`, `is_group == 0`.
  - `company`: Owning legal entity.
  - `is_company_account`: Toggle (0 or 1). When 0, exposes required `party_type` (Customer, Supplier, Employee, Shareholder) and `party`.
  - `is_default`: Designates the company's primary operating account.
  - `is_credit_card`: Flags accounts functioning as credit lines.
  - `iban`: International Bank Account Number, formatted without spaces, validated against UAE regex `^AE\d{21}$`.
  - `bank_account_no`: Internal account number.
  - `branch_code`: Local routing/branch identifier.
  - `wps_agent`: Link to `WPS Agent` (filtered to `is_active == 1`). Required for employer payroll accounts and employee salary deposit accounts.
  - `disabled`: Soft deactivation flag.

### 2.3 Company Banking & WPS Settings (`Company`)
- Company-level defaults for banking and wage compliance:
  - `default_bank_account`: Fallback account for incoming/outgoing funds.
  - `wps_enabled`: Master switch for MOHRE WPS compliance.
  - `mohre_establishment_id`: 13-digit employer ID registered with MOHRE.
  - `default_wps_bank_account`: Link to company `Bank Account` designated for WPS SIF file debiting.

### 2.4 Mode of Payment (`Mode of Payment`)
- Mapping tender types (Wire Transfer, Cash, Credit Card, Cheque) to underlying GL accounts and default bank accounts per company.

### 2.5 Bank Reconciliation & Clearance
- Reconciliation of uncleared Payment Entries and Journal Entries against bank statements.
- Direct clearance date stamping via `taxmate.api.bank_reconciliation.mark_cleared`.
