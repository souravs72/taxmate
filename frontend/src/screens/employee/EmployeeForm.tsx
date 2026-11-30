/**
 * Employee create/edit form.
 * Callers: App.tsx /employees/new, /employees/:name/edit.
 * API: taxmate.api.resource.insert/save on "Employee".
 */
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useFrappeGetCall } from "frappe-react-sdk";

import { DT, METHOD } from "../../lib/frappe";
import { useDoc, useInsert, useSave } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { t } from "../../i18n/strings";
import { Card, CheckField, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import LinkField from "../../components/LinkField";
import { FormActions, FormLayout } from "../../components/form";

type Doc = {
  name: string;
  first_name: string;
  middle_name?: string;
  last_name?: string;
  employee_name?: string;
  gender: string;
  date_of_birth: string;
  date_of_joining: string;
  company: string;
  status: string;
  department?: string;
  designation?: string;
  branch?: string;
  employment_type?: string;
  cell_number?: string;
  personal_email?: string;
  company_email?: string;
  bank_name?: string;
  bank_ac_no?: string;
  iban?: string;
  salary_mode?: string;
  wps_eligible?: number;
  mohre_person_id?: string;
  wps_agent?: string;
};

const AE_IBAN = /^AE\d{21}$/;
const tidy = (raw: string) => raw.replace(/\s+/g, "").toUpperCase();

const GENDERS = ["Male", "Female", "Other"];
const STATUSES = ["Active", "Inactive", "Suspended", "Left"];
const SALARY_MODES = ["Bank", "Cheque", "Cash"];

export default function EmployeeForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const session = useSession();
  const isNew = name === "new";

  const existing = useDoc<Doc>(DT.employee, isNew ? undefined : name, isNew ? null : name, { isPaused: () => isNew });
  const create = useInsert();
  const update = useSave();

  const flags = useFrappeGetCall<{ message: { enable_wps?: boolean } }>(
    METHOD.getFeatureFlags,
    undefined,
    "employee-flags",
    { revalidateOnFocus: false },
  );
  const wps = !!flags.data?.message?.enable_wps;

  const [form, setFormState] = useState({
    first_name: "",
    middle_name: "",
    last_name: "",
    gender: "Male",
    date_of_birth: "",
    date_of_joining: new Date().toISOString().slice(0, 10),
    company: session.company ?? "",
    status: "Active",
    department: "",
    designation: "",
    branch: "",
    employment_type: "",
    cell_number: "",
    personal_email: "",
    company_email: "",
    bank_name: "",
    bank_ac_no: "",
    iban: "",
    salary_mode: "Bank",
    wps_eligible: 1 as 0 | 1,
    mohre_person_id: "",
    wps_agent: "",
  });
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    const d = existing.data;
    if (!d) return;
    setFormState({
      first_name: d.first_name || "",
      middle_name: d.middle_name || "",
      last_name: d.last_name || "",
      gender: d.gender || "Male",
      date_of_birth: d.date_of_birth || "",
      date_of_joining: d.date_of_joining || "",
      company: d.company || session.company || "",
      status: d.status || "Active",
      department: d.department || "",
      designation: d.designation || "",
      branch: d.branch || "",
      employment_type: d.employment_type || "",
      cell_number: d.cell_number || "",
      personal_email: d.personal_email || "",
      company_email: d.company_email || "",
      bank_name: d.bank_name || "",
      bank_ac_no: d.bank_ac_no || "",
      iban: d.iban || "",
      salary_mode: d.salary_mode || "Bank",
      wps_eligible: (d.wps_eligible ?? 1) as 0 | 1,
      mohre_person_id: d.mohre_person_id || "",
      wps_agent: d.wps_agent || "",
    });
  }, [existing.data, session.company]);

  const set = (k: string, v: string | number) => setFormState((f) => ({ ...f, [k]: v }));
  const ibanOdd = !!form.iban && !AE_IBAN.test(form.iban);
  const ready = !!form.first_name.trim() && !!form.company && !!form.gender && !!form.date_of_birth && !!form.date_of_joining;

  async function saveFn() {
    if (!ready) return;
    setBusy(true);
    setSaveError(null);
    try {
      if (isNew) {
        const doc = await create.createDoc(DT.employee, { ...form, doctype: DT.employee }) as { name: string };
        nav(`/employees/${encodeURIComponent(doc.name)}`);
      } else {
        await update.updateDoc(DT.employee, name, form);
        nav(`/employees/${encodeURIComponent(name)}`);
      }
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/employees")}>
            {t("emp.title")}
          </button>
        }
        title={isNew ? t("emp.newTitle") : t("emp.editTitle")}
        actions={!isNew ? <DocHistory doctype={DT.employee} name={name} /> : null}
      />
      {saveError && <ErrorBox error={saveError} />}
      <FormLayout>
        <Card title={t("emp.personalDetails")}>
          <div className="fg">
            <Field label={t("emp.firstName")} required>
              <input
                type="text"
                value={form.first_name}
                onChange={(e) => set("first_name", e.target.value)}
                placeholder={t("emp.firstNamePh")}
              />
            </Field>
            <Field label={t("emp.middleName")}>
              <input
                type="text"
                value={form.middle_name}
                onChange={(e) => set("middle_name", e.target.value)}
              />
            </Field>
            <Field label={t("emp.lastName")}>
              <input
                type="text"
                value={form.last_name}
                onChange={(e) => set("last_name", e.target.value)}
              />
            </Field>
            <Field label={t("emp.gender")} required>
              <select
                className="ctl"
                value={form.gender}
                onChange={(e) => set("gender", e.target.value)}
              >
                {GENDERS.map((g) => (
                  <option key={g} value={g}>{t(`emp.gender.${g}`)}</option>
                ))}
              </select>
            </Field>
            <Field label={t("emp.dateOfBirth")} required>
              <input
                type="date"
                value={form.date_of_birth}
                onChange={(e) => set("date_of_birth", e.target.value)}
              />
            </Field>
          </div>
        </Card>

        <Card title={t("emp.employmentDetails")}>
          <div className="fg">
            <Field label={t("emp.company")} required>
              <LinkField
                doctype="Company"
                value={form.company}
                onChange={(v) => set("company", v)}
                placeholder={t("emp.companyPh")}
              />
            </Field>
            <Field label={t("emp.status")} required>
              <select
                className="ctl"
                value={form.status}
                onChange={(e) => set("status", e.target.value)}
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label={t("emp.dateOfJoining")} required>
              <input
                type="date"
                value={form.date_of_joining}
                onChange={(e) => set("date_of_joining", e.target.value)}
              />
            </Field>
            <Field label={t("emp.department")}>
              <LinkField
                doctype="Department"
                value={form.department}
                onChange={(v) => set("department", v)}
                filters={form.company ? { company: form.company } : undefined}
                placeholder={t("emp.departmentPh")}
              />
            </Field>
            <Field label={t("emp.designation")}>
              <LinkField
                doctype="Designation"
                value={form.designation}
                onChange={(v) => set("designation", v)}
                placeholder={t("emp.designationPh")}
              />
            </Field>
            <Field label={t("emp.branch")}>
              <LinkField
                doctype="Branch"
                value={form.branch}
                onChange={(v) => set("branch", v)}
                placeholder={t("emp.branchPh")}
              />
            </Field>
            <Field label={t("emp.employmentType")}>
              <LinkField
                doctype="Employment Type"
                value={form.employment_type}
                onChange={(v) => set("employment_type", v)}
                placeholder={t("emp.employmentTypePh")}
              />
            </Field>
          </div>
        </Card>

        {wps ? (
          <Card title={t("emp.wpsSection")}>
            <div className="fg">
              <CheckField
                label={t("emp.wpsEligible")}
                hint={t("emp.wpsEligibleHint")}
                checked={!!form.wps_eligible}
                onChange={(on) => set("wps_eligible", on ? 1 : 0)}
              />
              <Field label={t("emp.mohrePersonId")} hint={t("emp.mohrePersonIdHint")}>
                <input
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  value={form.mohre_person_id}
                  onChange={(e) => set("mohre_person_id", e.target.value.trim())}
                  placeholder="e.g. 14-digit Labour Card ID"
                />
              </Field>
              <Field label={t("emp.wpsAgent")} hint={t("emp.wpsAgentHint")}>
                <LinkField
                  doctype="WPS Agent"
                  value={form.wps_agent}
                  onChange={(v) => set("wps_agent", v)}
                  filters={{ is_active: 1 }}
                  placeholder={t("emp.wpsAgentPh")}
                />
              </Field>
            </div>
          </Card>
        ) : null}

        <Card title={t("emp.salaryAndBank")}>
          <div className="fg">
            <Field label={t("emp.salaryMode")}>
              <select
                className="ctl"
                value={form.salary_mode}
                onChange={(e) => set("salary_mode", e.target.value)}
              >
                {SALARY_MODES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label={t("emp.bankName")}>
              <input
                type="text"
                value={form.bank_name}
                onChange={(e) => set("bank_name", e.target.value)}
                placeholder={t("emp.bankNamePh")}
              />
            </Field>
            <Field label={t("emp.bankAccountNo")}>
              <input
                type="text"
                dir="ltr"
                value={form.bank_ac_no}
                onChange={(e) => set("bank_ac_no", e.target.value.trim())}
                placeholder={t("emp.bankAccountNoPh")}
              />
            </Field>
            <Field label={t("emp.iban")} hint={ibanOdd ? t("ba.ibanOdd") : t("ba.ibanHint")}>
              <input
                type="text"
                dir="ltr"
                value={form.iban}
                onChange={(e) => set("iban", tidy(e.target.value))}
                placeholder={t("ba.ibanPh")}
              />
            </Field>
          </div>
        </Card>

        <Card title={t("emp.contactDetails")}>
          <div className="fg">
            <Field label={t("emp.cellNumber")}>
              <input
                type="tel"
                dir="ltr"
                value={form.cell_number}
                onChange={(e) => set("cell_number", e.target.value.trim())}
                placeholder="+971 50 000 0000"
              />
            </Field>
            <Field label={t("emp.personalEmail")}>
              <input
                type="email"
                dir="ltr"
                value={form.personal_email}
                onChange={(e) => set("personal_email", e.target.value.trim())}
                placeholder="name@example.com"
              />
            </Field>
            <Field label={t("emp.companyEmail")}>
              <input
                type="email"
                dir="ltr"
                value={form.company_email}
                onChange={(e) => set("company_email", e.target.value.trim())}
                placeholder="name@company.ae"
              />
            </Field>
          </div>
        </Card>

        <FormActions
          onSave={() => void saveFn()}
          onDiscard={() => nav(isNew ? "/employees" : `/employees/${encodeURIComponent(name)}`)}
          busy={busy}
          ready={ready}
        />
      </FormLayout>
    </>
  );
}
