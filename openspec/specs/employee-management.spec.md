# Specification: Employee Management & HR Setup

## 1. Scope & Purpose
Defines baseline capabilities for managing the workforce in TaxMate SPA, integrating Frappe HRMS and ERPNext employee structures under a dedicated `Employees` sidebar menu.

## 2. Baseline Capabilities

### 2.1 Organizational Structure
- **Department**: Hierarchical departmental breakdown (`department_name`, `company`, `parent_department`).
- **Designation**: Job titles and functional roles (`designation_name`, `description`).
- **Branch**: Geographic company branches (`branch`, `company`).
- **Employment Type**: Contract classifications (Full-time, Part-time, Contract, Intern).
- **Employee Grade**: Seniority tiering.

### 2.2 Employee Master (`Employee`)
- **Primary Data**: Employee ID, Full Name, Gender, Date of Birth, Date of Joining, Status (Active, Inactive, Suspended, Left).
- **Organizational Alignment**: Department, Designation, Branch, Reports To, Company.
- **Banking & Compensation**:
  - `bank_name`: Financial institution.
  - `bank_ac_no`: Account number.
  - `iban`: UAE IBAN string.
  - `payroll_cost_center`: Cost allocation code.
- **UAE WPS Compliance**:
  - `mohre_person_id`: 14-digit Labour Card Person ID.
  - `wps_eligible`: Checkbox indicating mandatory inclusion in monthly SIF runs.
  - `wps_agent`: Link to designated salary disbursement exchange or bank.
- **Attendance & Leaves**: Assigned `Holiday List`, default shift.
- **Contact & Identification**: Email, mobile number, Emirates ID, Passport details.

### 2.3 Leave & Attendance Management
- **Holiday List**: Company holiday calendar (`holiday_list_name`, `from_date`, `to_date`, child holidays).
- **Leave Type**: Paid, Sick, Annual, Maternity leave definitions.
- **Leave Allocation**: Annual quota assignment per employee and leave type.
- **Leave Application**: Employee leave requests with start/end date, approval workflow (`Draft` -> `Applied` -> `Approved` / `Rejected`).
- **Attendance**: Daily records (`Present`, `Absent`, `On Leave`, `Half Day`).
