/**
 * Employee Desk Form (create, view, and edit).
 * Callers: App.tsx /employees/new, /employees/:name, /employees/:name/edit.
 * API: taxmate.api.resource.insert/save on "Employee".
 * Uses Frappe Desk layout engine (form_layout.get + DocTabShell):
 * renders Overview, Address & Contacts, Salary & Bank, Personal Bio, Joining, Exit, Connections.
 */
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDeskForm } from "../../lib/deskForm";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import { statusClass } from "../../components/DocList";
import { CreateMenu } from "../../components/ActionMenu";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

export default function EmployeeForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const session = useSession();
  const writable = canWrite(session);

  const isEditRoute = location.pathname.endsWith("/edit");
  const { isNew, existing, values, setField, seed, save, busy, saveError } = useDeskForm(
    DT.employee,
    name,
  );
  const [isEditing, setIsEditing] = useState(isNew || isEditRoute);

  useEffect(() => {
    setIsEditing(isNew || isEditRoute);
  }, [isNew, isEditRoute]);

  useEffect(() => {
    if (!isNew) return;
    seed({
      company: session.company || "",
      status: "Active",
      date_of_joining: new Date().toISOString().slice(0, 10),
    });
  }, [isNew, seed, session.company]);

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const title = String(values.employee_name || values.name || name);
  const ready = !!String(values.first_name || values.employee_name || "").trim() && !!values.company;

  async function onSave() {
    try {
      const doc = await save();
      setIsEditing(false);
      nav(`/employees/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError displayed via ErrorBox */
    }
  }

  const status = String(values.status || "Active");

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/employees")}>
            {t("emp.title")}
          </button>
        }
        title={isNew ? t("emp.new") : title}
        actions={
          <>
            {!isNew && (
              <CreateMenu
                items={[
                  {
                    key: "salary-structure",
                    label: t("salstruct.title"),
                    onClick: () => nav("/salary-structures/new", { state: { mapped: { employee: name } } }),
                  },
                  {
                    key: "salary-slip",
                    label: t("slip.title"),
                    onClick: () => nav("/salary-slips/new", { state: { mapped: { employee: name } } }),
                  },
                  {
                    key: "leave",
                    label: t("leave.title"),
                    onClick: () => nav("/leave-applications/new", { state: { mapped: { employee: name } } }),
                  },
                  {
                    key: "attendance",
                    label: t("nav.attendances"),
                    onClick: () => nav("/attendances/new", { state: { mapped: { employee: name } } }),
                  },
                ]}
              />
            )}
            {!isNew && <DocHistory doctype={DT.employee} name={name} />}
            {isNew || isEditing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav("/employees");
                    else setIsEditing(false);
                  }}
                >
                  {t("soc.discard")}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !ready}
                  onClick={() => void onSave()}
                >
                  {busy ? t("soc.saving") : t("form.save")}
                </button>
              </>
            ) : writable ? (
              <button
                type="button"
                className="btn"
                onClick={() => setIsEditing(true)}
              >
                {t("form.edit")}
              </button>
            ) : null}
          </>
        }
      >
        {!isNew && (
          <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
            <span className="ordno">{name}</span>
            <Pill cls={statusClass(status)}>{status}</Pill>
            {values.designation ? <Pill cls="p-flat">{String(values.designation)}</Pill> : null}
            {values.department ? <Pill cls="p-flat">{String(values.department)}</Pill> : null}
            {values.branch ? <Pill cls="p-flat">{String(values.branch)}</Pill> : null}
            {values.company ? <Pill cls="p-flat">{String(values.company)}</Pill> : null}
            {values.wps_eligible ? <Pill cls="p-done">{t("emp.wpsEligible")}</Pill> : null}
            {values.mohre_person_id ? (
              <Pill cls="p-flat">
                {t("emp.mohrePersonId")}: <span dir="ltr">{String(values.mohre_person_id)}</span>
              </Pill>
            ) : null}
            {values.iban ? (
              <Pill cls="p-flat">
                <span dir="ltr">{String(values.iban)}</span>
              </Pill>
            ) : null}
          </p>
        )}
      </PageHead>

      <DocTabShell
        doctype={DT.employee}
        name={isNew ? "" : name}
        doc={values}
        onChange={isNew || isEditing ? setField : undefined}
      >
        {saveError ? <ErrorBox error={saveError} /> : null}
      </DocTabShell>
    </>
  );
}
