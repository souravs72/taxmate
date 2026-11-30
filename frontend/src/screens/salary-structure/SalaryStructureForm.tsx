/**
 * Salary Structure Desk Form (create, view, and edit).
 * Callers: App.tsx /salary-structures/new, /salary-structures/:name, /salary-structures/:name/edit.
 * API: taxmate.api.resource.insert/save on "Salary Structure".
 * Uses Frappe Desk layout engine (form_layout.get + DocTabShell):
 * renders Details, Earnings & Deductions, Account, Connections.
 */
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDeskForm } from "../../lib/deskForm";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

export default function SalaryStructureForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const session = useSession();
  const writable = canWrite(session);

  const isEditRoute = location.pathname.endsWith("/edit");
  const { isNew, existing, values, setField, seed, save, busy, saveError } = useDeskForm(
    DT.salaryStructure,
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
      is_active: "Yes",
      payroll_frequency: "Monthly",
    });
  }, [isNew, seed, session.company]);

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const title = String(values.name || name);
  const ready = !!values.company;

  async function onSave() {
    try {
      const doc = await save();
      setIsEditing(false);
      nav(`/salary-structures/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError */
    }
  }

  const activeStatus = String(values.is_active || "Yes");

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/salary-structures")}>
            {t("salstruct.title")}
          </button>
        }
        title={isNew ? t("salstruct.new") : title}
        actions={
          <>
            {!isNew && <DocHistory doctype={DT.salaryStructure} name={name} />}
            {isNew || isEditing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav("/salary-structures");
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
            <Pill cls={activeStatus === "Yes" ? "p-done" : "p-cxl"}>
              {activeStatus === "Yes" ? t("list.yes") || "Active" : t("list.no") || "Inactive"}
            </Pill>
            {values.company ? <Pill cls="p-flat">{String(values.company)}</Pill> : null}
            {values.currency ? <Pill cls="p-flat">{String(values.currency)}</Pill> : null}
            {values.payroll_frequency ? <Pill cls="p-flat">{String(values.payroll_frequency)}</Pill> : null}
          </p>
        )}
      </PageHead>

      <DocTabShell
        doctype={DT.salaryStructure}
        name={isNew ? "" : name}
        doc={values}
        onChange={isNew || isEditing ? setField : undefined}
      >
        {saveError ? <ErrorBox error={saveError} /> : null}
      </DocTabShell>
    </>
  );
}
