/**
 * Salary Slip Desk Form (create, view, and edit).
 * Callers: App.tsx /salary-slips/new, /salary-slips/:name, /salary-slips/:name/edit.
 * API: taxmate.api.resource.insert/save on "Salary Slip" + workflow submit/cancel.
 * Uses Frappe Desk layout engine (form_layout.get + DocTabShell).
 */
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import { DT, METHOD } from "../../lib/frappe";
import { useDeskForm } from "../../lib/deskForm";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { money } from "../../lib/format";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import { statusClass } from "../../components/DocList";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

export default function SalarySlipForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const session = useSession();
  const writable = canWrite(session);

  const isEditRoute = location.pathname.endsWith("/edit");
  const { isNew, existing, values, setField, seed, save, busy, saveError } = useDeskForm(
    DT.salarySlip,
    name,
  );
  const [isEditing, setIsEditing] = useState(isNew || isEditRoute);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [workflowError, setWorkflowError] = useState<unknown>(null);

  const submitCall = useFrappePostCall(METHOD.submit);
  const cancelCall = useFrappePostCall(METHOD.cancel);

  useEffect(() => {
    setIsEditing(isNew || isEditRoute);
  }, [isNew, isEditRoute]);

  useEffect(() => {
    if (!isNew) return;
    const mapped = (location.state as { mapped?: Record<string, unknown> } | null)?.mapped;
    seed({
      company: session.company || "",
      posting_date: new Date().toISOString().slice(0, 10),
      ...(mapped || {}),
    });
  }, [isNew, seed, session.company, location.state]);

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const title = String(values.employee_name || values.employee || values.name || name);
  const ready = !!values.employee && !!values.company;
  const docstatus = Number(values.docstatus ?? 0);
  const status = String(values.status || (docstatus === 1 ? "Submitted" : docstatus === 2 ? "Cancelled" : "Draft"));

  async function onSave() {
    try {
      const doc = await save();
      setIsEditing(false);
      nav(`/salary-slips/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError */
    }
  }

  async function handleSubmit() {
    if (!window.confirm("Submit this Salary Slip? This will post salary expenses.")) return;
    setWorkflowBusy(true);
    setWorkflowError(null);
    try {
      await submitCall.call({ doc: { doctype: DT.salarySlip, name } });
      await existing.mutate();
    } catch (err) {
      setWorkflowError(err);
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function handleCancel() {
    if (!window.confirm("Cancel this Salary Slip?")) return;
    setWorkflowBusy(true);
    setWorkflowError(null);
    try {
      await cancelCall.call({ doctype: DT.salarySlip, name });
      await existing.mutate();
    } catch (err) {
      setWorkflowError(err);
    } finally {
      setWorkflowBusy(false);
    }
  }

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/salary-slips")}>
            {t("slip.title")}
          </button>
        }
        title={isNew ? t("slip.new") : title}
        actions={
          <>
            {!isNew && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => window.open(`/api/method/frappe.utils.print_format.download_pdf?doctype=${encodeURIComponent(DT.salarySlip)}&name=${encodeURIComponent(name)}&format=Standard`, "_blank")}
              >
                {t("doc.print") || "Print"}
              </button>
            )}
            {!isNew && <DocHistory doctype={DT.salarySlip} name={name} />}
            {isNew || isEditing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav("/salary-slips");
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
              <>
                {docstatus === 0 && (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={workflowBusy}
                    onClick={() => void handleSubmit()}
                  >
                    {workflowBusy ? t("soc.saving") : t("doc.submit") || "Submit"}
                  </button>
                )}
                {docstatus === 1 && (
                  <button
                    type="button"
                    className="btn ghost danger"
                    disabled={workflowBusy}
                    onClick={() => void handleCancel()}
                  >
                    {workflowBusy ? t("soc.saving") : t("doc.cancel") || "Cancel"}
                  </button>
                )}
                {docstatus === 0 && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setIsEditing(true)}
                  >
                    {t("form.edit")}
                  </button>
                )}
              </>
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
            {values.net_pay != null ? (
              <Pill cls="p-done">
                {t("slip.netPay") || "Net Pay"}: {money(Number(values.net_pay))}
              </Pill>
            ) : null}
          </p>
        )}
      </PageHead>

      <DocTabShell
        doctype={DT.salarySlip}
        name={isNew ? "" : name}
        doc={values}
        onChange={isNew || (isEditing && docstatus === 0) ? setField : undefined}
      >
        {saveError ? <ErrorBox error={saveError} /> : null}
        {workflowError ? <ErrorBox error={workflowError} /> : null}
      </DocTabShell>
    </>
  );
}
