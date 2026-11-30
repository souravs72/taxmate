/**
 * Employee detail — read-only view with Edit action for writers.
 * Callers: App.tsx /employees/:name.
 * API: taxmate.api.resource.get on "Employee".
 */
import { useNavigate, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDoc } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

type EmployeeDoc = {
  name: string;
  employee_name?: string;
  first_name?: string;
  last_name?: string;
  company?: string;
  department?: string;
  designation?: string;
  branch?: string;
  status?: string;
  gender?: string;
  date_of_birth?: string;
  date_of_joining?: string;
  cell_number?: string;
  company_email?: string;
  personal_email?: string;
  bank_name?: string;
  bank_ac_no?: string;
  iban?: string;
  wps_eligible?: number;
  mohre_person_id?: string;
  wps_agent?: string;
};

export default function EmployeeDetail() {
  const { name = "" } = useParams();
  const nav = useNavigate();
  const session = useSession();
  const { data, error, isLoading, mutate } = useDoc<EmployeeDoc>(DT.employee, name);
  const writable = canWrite(session);

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  const statusCls = data.status === "Active" ? "p-done" : data.status === "Left" ? "p-cxl" : "p-open";

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/employees")}>
            {t("emp.title")}
          </button>
        }
        title={data.employee_name || data.name}
        actions={
          <>
            <DocHistory doctype={DT.employee} name={name} />
            {writable ? (
              <button
                type="button"
                className="btn ghost"
                onClick={() => nav(`/employees/${encodeURIComponent(name)}/edit`)}
              >
                {t("inv.edit")}
              </button>
            ) : null}
          </>
        }
      >
        <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
          <span className="ordno">{data.name}</span>
          {data.status ? <Pill cls={statusCls}>{data.status}</Pill> : null}
          {data.designation ? <Pill cls="p-flat">{data.designation}</Pill> : null}
          {data.department ? <Pill cls="p-flat">{data.department}</Pill> : null}
          {data.branch ? <Pill cls="p-flat">{data.branch}</Pill> : null}
          {data.company ? <Pill cls="p-flat">{data.company}</Pill> : null}
          {data.wps_eligible ? (
            <Pill cls="p-done">{t("emp.wpsEligible")}</Pill>
          ) : null}
          {data.mohre_person_id ? (
            <Pill cls="p-flat">{t("emp.mohrePersonId")}: <span dir="ltr">{data.mohre_person_id}</span></Pill>
          ) : null}
          {data.iban ? (
            <Pill cls="p-flat"><span dir="ltr">{data.iban}</span></Pill>
          ) : null}
        </p>
      </PageHead>

      <DocTabShell
        doctype={DT.employee}
        name={name}
        doc={data as unknown as Record<string, unknown>}
      />
    </>
  );
}
