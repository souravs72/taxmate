/**
 * Payroll Entry Desk Form (create, view, and edit).
 * Callers: App.tsx /payroll-entries/new, /payroll-entries/:name, /payroll-entries/:name/edit.
 * API: taxmate.api.resource.insert/save on "Payroll Entry" + payroll actions.
 * Uses Frappe Desk layout engine (form_layout.get + DocTabShell):
 * renders Overview, Employees child table, Accounting & Payment, Connections.
 */
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import { DT, METHOD } from "../../lib/frappe";
import { useDeskForm } from "../../lib/deskForm";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import { statusClass } from "../../components/DocList";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

export default function PayrollEntryForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const session = useSession();
  const writable = canWrite(session);

  const isEditRoute = location.pathname.endsWith("/edit");
  const { isNew, existing, values, setField, seed, save, busy, saveError } = useDeskForm(
    DT.payrollEntry,
    name,
  );
  const [isEditing, setIsEditing] = useState(isNew || isEditRoute);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const getEmployeesCall = useFrappePostCall(METHOD.fillPayrollEmployees);
  const createSlipsCall = useFrappePostCall(METHOD.createPayrollSalarySlips);
  const cancelCall = useFrappePostCall(METHOD.cancel);

  useEffect(() => {
    setIsEditing(isNew || isEditRoute);
  }, [isNew, isEditRoute]);

  useEffect(() => {
    if (!isNew) return;
    const today = new Date().toISOString().slice(0, 10);
    seed({
      company: session.company || "",
      posting_date: today,
      payroll_frequency: "Monthly",
    });
  }, [isNew, seed, session.company]);

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const title = String(values.name || name);
  const ready = !!values.company && !!values.posting_date;
  const docstatus = Number(values.docstatus ?? 0);
  const status = String(values.status || (docstatus === 1 ? "Submitted" : docstatus === 2 ? "Cancelled" : "Draft"));
  const employees = Array.isArray(values.employees) ? values.employees : [];

  async function onSave() {
    try {
      const doc = await save();
      setIsEditing(false);
      nav(`/payroll-entries/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError */
    }
  }

  async function handleGetEmployees() {
    setActionBusy(true);
    setActionError(null);
    try {
      await getEmployeesCall.call({ payroll_entry: name });
      await existing.mutate();
    } catch (err) {
      setActionError(err);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCreateSlips() {
    if (!window.confirm("Submit this Payroll Entry and generate Salary Slips?")) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await createSlipsCall.call({ payroll_entry: name });
      await existing.mutate();
    } catch (err) {
      setActionError(err);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancel() {
    if (!window.confirm("Cancel this Payroll Entry?")) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await cancelCall.call({ doctype: DT.payrollEntry, name });
      await existing.mutate();
    } catch (err) {
      setActionError(err);
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/payroll-entries")}>
            {t("payroll.title")}
          </button>
        }
        title={isNew ? t("payroll.new") : title}
        actions={
          <>
            {!isNew && <DocHistory doctype={DT.payrollEntry} name={name} />}
            {!isNew && docstatus === 0 && (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={actionBusy || busy}
                  onClick={() => void handleGetEmployees()}
                >
                  {actionBusy ? t("soc.saving") : t("payroll.getEmployees") || "Get Employees"}
                </button>
                {employees.length > 0 && (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={actionBusy || busy}
                    onClick={() => void handleCreateSlips()}
                  >
                    {actionBusy ? t("soc.saving") : t("payroll.createSlips") || "Create Salary Slips"}
                  </button>
                )}
              </>
            )}
            {!isNew && docstatus === 1 && (
              <button
                type="button"
                className="btn ghost danger"
                disabled={actionBusy}
                onClick={() => void handleCancel()}
              >
                {actionBusy ? t("soc.saving") : t("doc.cancel") || "Cancel"}
              </button>
            )}
            {isNew || isEditing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav("/payroll-entries");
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
            ) : writable && docstatus === 0 ? (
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
            {values.company ? <Pill cls="p-flat">{String(values.company)}</Pill> : null}
            {values.posting_date ? <Pill cls="p-flat">{String(values.posting_date)}</Pill> : null}
            {values.currency ? <Pill cls="p-flat">{String(values.currency)}</Pill> : null}
            {employees.length ? (
              <Pill cls="p-done">
                {employees.length} {t("wps.employees") || "Employees"}
              </Pill>
            ) : null}
          </p>
        )}
      </PageHead>

      <DocTabShell
        doctype={DT.payrollEntry}
        name={isNew ? "" : name}
        doc={values}
        onChange={isNew || (isEditing && docstatus === 0) ? setField : undefined}
      >
        {saveError ? <ErrorBox error={saveError} /> : null}
        {actionError ? <ErrorBox error={actionError} /> : null}
      </DocTabShell>
    </>
  );
}
