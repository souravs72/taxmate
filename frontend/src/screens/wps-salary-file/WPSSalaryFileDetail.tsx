/**
 * UAE WPS Salary File Form, Detail & Compliance Cockpit.
 * Callers: App.tsx /wps-salary-files/new, /wps-salary-files/:name, /wps-salary-files/:name/edit.
 * API: taxmate.api.resource.insert/save on "WPS Salary File",
 *      plus doc methods fetch_salary_slips, generate_sif, mark_as_sent_to_bank.
 */
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import { DT } from "../../lib/frappe";
import { useDeskForm } from "../../lib/deskForm";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { money } from "../../lib/format";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import { statusClass } from "../../components/DocList";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

export default function WPSSalaryFileDetail() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const session = useSession();
  const writable = canWrite(session);

  const isEditRoute = location.pathname.endsWith("/edit");
  const { isNew, existing, values, setField, seed, save, busy, saveError } = useDeskForm(
    DT.wpsSalaryFile,
    name,
  );
  const [isEditing, setIsEditing] = useState(isNew || isEditRoute);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const fetchSlipsCall = useFrappePostCall(
    "uae_wps.uae_wps.doctype.wps_salary_file.wps_salary_file.WPSSalaryFile.fetch_salary_slips",
  );
  const generateSifCall = useFrappePostCall(
    "uae_wps.uae_wps.doctype.wps_salary_file.wps_salary_file.WPSSalaryFile.generate_sif",
  );
  const markSentCall = useFrappePostCall(
    "uae_wps.uae_wps.doctype.wps_salary_file.wps_salary_file.WPSSalaryFile.mark_as_sent_to_bank",
  );

  useEffect(() => {
    setIsEditing(isNew || isEditRoute);
  }, [isNew, isEditRoute]);

  useEffect(() => {
    if (!isNew) return;
    seed({
      company: session.company || "",
      salary_month: new Date().toISOString().slice(0, 7),
      status: "Draft",
    });
  }, [isNew, seed, session.company]);

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const ready = !!values.company;
  const status = String(values.status || "Draft");
  const docstatus = Number(values.docstatus ?? 0);
  const totalEmployees = Number(values.total_employees || 0);

  const canFetch = !isNew && writable && (status === "Draft" || status === "Validated");
  const canGenerate = !isNew && writable && (status === "Draft" || status === "Validated") && totalEmployees > 0;
  const canMarkSent = !isNew && writable && status === "Generated" && docstatus === 1;

  const compliancePct = Number(values.percent_of_wages_due ?? 0);
  const compliant = compliancePct >= 90;

  async function onSave() {
    try {
      const doc = await save();
      setIsEditing(false);
      nav(`/wps-salary-files/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError */
    }
  }

  async function handleFetchSlips() {
    setActionBusy(true);
    setActionError(null);
    try {
      await fetchSlipsCall.call({ docname: name });
      await existing.mutate();
    } catch (err) {
      setActionError(err);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleGenerateSif() {
    setActionBusy(true);
    setActionError(null);
    try {
      await generateSifCall.call({ docname: name });
      await existing.mutate();
    } catch (err) {
      setActionError(err);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleMarkSent() {
    setActionBusy(true);
    setActionError(null);
    try {
      await markSentCall.call({ docname: name });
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
          <button type="button" className="btn quiet" onClick={() => nav("/wps-salary-files")}>
            {t("wps.title")}
          </button>
        }
        title={isNew ? t("wps.new") : String(values.name || name)}
        actions={
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {!isNew && <DocHistory doctype={DT.wpsSalaryFile} name={name} />}
            {canFetch && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => void handleFetchSlips()}
                disabled={actionBusy || busy}
              >
                {t("wps.fetchSlips")}
              </button>
            )}
            {canGenerate && (
              <button
                type="button"
                className="btn primary"
                onClick={() => void handleGenerateSif()}
                disabled={actionBusy || busy}
              >
                {t("wps.generateSif")}
              </button>
            )}
            {canMarkSent && (
              <button
                type="button"
                className="btn primary"
                onClick={() => void handleMarkSent()}
                disabled={actionBusy || busy}
              >
                {t("wps.markSent")}
              </button>
            )}
            {values.sif_file ? (
              <a
                href={String(values.sif_file)}
                download={String(values.file_name || `${name}.sif`)}
                className="btn ghost"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("wps.downloadSif")}
              </a>
            ) : null}
            {isNew || isEditing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav("/wps-salary-files");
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
          </div>
        }
      >
        {!isNew && (
          <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
            <span className="ordno">{name}</span>
            <Pill cls={statusClass(status)}>{status}</Pill>
            {values.company ? <Pill cls="p-flat">{String(values.company)}</Pill> : null}
            {values.salary_month ? <Pill cls="p-flat">{String(values.salary_month)}</Pill> : null}
            {totalEmployees ? (
              <Pill cls="p-flat">
                {totalEmployees} {t("wps.employees")}
              </Pill>
            ) : null}
            {values.total_salary != null ? (
              <Pill cls="p-flat">{money(Number(values.total_salary))}</Pill>
            ) : null}
          </p>
        )}
      </PageHead>

      {actionError && <ErrorBox error={actionError} />}
      {saveError && <ErrorBox error={saveError} />}

      <DocTabShell
        doctype={DT.wpsSalaryFile}
        name={isNew ? "" : name}
        doc={values}
        onChange={isNew || (isEditing && docstatus === 0) ? setField : undefined}
        extras={
          !isNew ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16, marginBottom: 16 }}>
              <Card title={t("wps.complianceHeader")}>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("wps.compliancePct")}:</span>
                    <Pill cls={compliant ? "p-done" : "p-cxl"}>
                      {compliancePct.toFixed(1)}% {compliant ? t("wps.compliant") : t("wps.nonCompliant")}
                    </Pill>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("wps.wagesDue")}:</span>
                    <span style={{ fontWeight: 600 }}>{money(Number(values.wages_due || 0))}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("wps.wagesInFile")}:</span>
                    <span style={{ fontWeight: 600 }}>{money(Number(values.wages_in_file || 0))}</span>
                  </div>
                  {values.employees_below_85 ? (
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 13, color: "var(--danger)" }}>{t("wps.below85")}:</span>
                      <span style={{ fontWeight: 600, color: "var(--danger)" }}>{String(values.employees_below_85)}</span>
                    </div>
                  ) : null}
                </div>
              </Card>

              <Card title={t("wps.fileInfo")}>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("wps.fileName")}:</span>
                    <span style={{ fontWeight: 500, fontFamily: "monospace", fontSize: 12 }} dir="ltr">
                      {String(values.file_name || "—")}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("wps.generatedAt")}:</span>
                    <span style={{ fontSize: 13 }}>{String(values.generated_at || "—")}</span>
                  </div>
                  {values.file_hash ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("wps.fileHash")}:</span>
                      <span style={{ fontSize: 11, fontFamily: "monospace", wordBreak: "break-all", color: "var(--text-secondary)" }} dir="ltr">
                        {String(values.file_hash)}
                      </span>
                    </div>
                  ) : null}
                </div>
              </Card>
            </div>
          ) : null
        }
      />
    </>
  );
}
