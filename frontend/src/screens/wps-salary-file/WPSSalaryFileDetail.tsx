/**
 * UAE WPS Salary File Detail & Compliance Cockpit.
 * Callers: App.tsx /wps-salary-files/:name.
 * API: taxmate.api.resource.get on "WPS Salary File",
 *      plus doc methods fetch_salary_slips, generate_sif, mark_as_sent_to_bank.
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import { DT } from "../../lib/frappe";
import { useDoc } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { money } from "../../lib/format";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

type WPSDoc = {
  name: string;
  company: string;
  payroll_entry?: string;
  salary_month?: string;
  currency?: string;
  status: "Draft" | "Validated" | "Generated" | "Sent to Bank" | "Accepted" | "Rejected";
  employer_bank_account?: string;
  wps_agent?: string;
  wps_file_format?: string;
  total_employees?: number;
  total_fixed_salary?: number;
  total_variable_salary?: number;
  total_salary?: number;
  sif_file?: string;
  file_name?: string;
  file_hash?: string;
  generated_at?: string;
  wages_due?: number;
  wages_in_file?: number;
  percent_of_wages_due?: number;
  employees_below_85?: number;
  docstatus?: number;
};

export default function WPSSalaryFileDetail() {
  const { name = "" } = useParams();
  const nav = useNavigate();
  const session = useSession();
  const { data, error, isLoading, mutate } = useDoc<WPSDoc>(DT.wpsSalaryFile, name);
  const writable = canWrite(session);

  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const fetchSlipsCall = useFrappePostCall("uae_wps.uae_wps.doctype.wps_salary_file.wps_salary_file.WPSSalaryFile.fetch_salary_slips");
  const generateSifCall = useFrappePostCall("uae_wps.uae_wps.doctype.wps_salary_file.wps_salary_file.WPSSalaryFile.generate_sif");
  const markSentCall = useFrappePostCall("uae_wps.uae_wps.doctype.wps_salary_file.wps_salary_file.WPSSalaryFile.mark_as_sent_to_bank");

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  async function handleFetchSlips() {
    setActionBusy(true);
    setActionError(null);
    try {
      await fetchSlipsCall.call({ docname: name });
      await mutate();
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
      await mutate();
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
      await mutate();
    } catch (err) {
      setActionError(err);
    } finally {
      setActionBusy(false);
    }
  }

  const canFetch = writable && (data.status === "Draft" || data.status === "Validated");
  const canGenerate = writable && (data.status === "Draft" || data.status === "Validated") && !!data.total_employees;
  const canMarkSent = writable && data.status === "Generated" && data.docstatus === 1;

  const statusCls =
    data.status === "Generated" || data.status === "Accepted"
      ? "p-done"
      : data.status === "Rejected"
      ? "p-cxl"
      : data.status === "Sent to Bank"
      ? "p-done"
      : "p-open";

  const compliancePct = data.percent_of_wages_due ?? 0;
  const compliant = compliancePct >= 90;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/wps-salary-files")}>
            {t("wps.title")}
          </button>
        }
        title={data.name}
        actions={
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <DocHistory doctype={DT.wpsSalaryFile} name={name} />
            {canFetch && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => void handleFetchSlips()}
                disabled={actionBusy}
              >
                {t("wps.fetchSlips")}
              </button>
            )}
            {canGenerate && (
              <button
                type="button"
                className="btn primary"
                onClick={() => void handleGenerateSif()}
                disabled={actionBusy}
              >
                {t("wps.generateSif")}
              </button>
            )}
            {canMarkSent && (
              <button
                type="button"
                className="btn primary"
                onClick={() => void handleMarkSent()}
                disabled={actionBusy}
              >
                {t("wps.markSent")}
              </button>
            )}
            {data.sif_file && (
              <a
                href={data.sif_file}
                download={data.file_name || `${data.name}.sif`}
                className="btn ghost"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("wps.downloadSif")}
              </a>
            )}
          </div>
        }
      >
        <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
          <span className="ordno">{data.name}</span>
          <Pill cls={statusCls}>{data.status}</Pill>
          <Pill cls="p-flat">{data.company}</Pill>
          {data.salary_month ? <Pill cls="p-flat">{data.salary_month}</Pill> : null}
          {data.total_employees ? (
            <Pill cls="p-flat">{data.total_employees} {t("wps.employees")}</Pill>
          ) : null}
          {data.total_salary != null ? (
            <Pill cls="p-flat">{money(data.total_salary)}</Pill>
          ) : null}
        </p>
      </PageHead>

      {actionError && <ErrorBox error={actionError} />}

      <DocTabShell
        doctype={DT.wpsSalaryFile}
        name={name}
        doc={data as unknown as Record<string, unknown>}
        extras={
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
                  <span style={{ fontWeight: 600 }}>{money(data.wages_due || 0)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("wps.wagesInFile")}:</span>
                  <span style={{ fontWeight: 600 }}>{money(data.wages_in_file || 0)}</span>
                </div>
                {data.employees_below_85 ? (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 13, color: "var(--danger)" }}>{t("wps.below85")}:</span>
                    <span style={{ fontWeight: 600, color: "var(--danger)" }}>{data.employees_below_85}</span>
                  </div>
                ) : null}
              </div>
            </Card>

            <Card title={t("wps.fileInfo")}>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("wps.fileName")}:</span>
                  <span style={{ fontWeight: 500, fontFamily: "monospace", fontSize: 12 }} dir="ltr">
                    {data.file_name || "—"}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("wps.generatedAt")}:</span>
                  <span style={{ fontSize: 13 }}>{data.generated_at || "—"}</span>
                </div>
                {data.file_hash ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("wps.fileHash")}:</span>
                    <span style={{ fontSize: 11, fontFamily: "monospace", wordBreak: "break-all", color: "var(--text-secondary)" }} dir="ltr">
                      {data.file_hash}
                    </span>
                  </div>
                ) : null}
              </div>
            </Card>
          </div>
        }
      />
    </>
  );
}
