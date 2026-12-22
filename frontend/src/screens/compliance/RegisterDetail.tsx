import LifecycleAction from "./LifecycleAction";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import { t, tStatus } from "../../i18n/strings";
import { deskPayload } from "../../lib/deskForm";
import { date } from "../../lib/format";
import { DT } from "../../lib/frappe";
import { useListViewSpec } from "../../lib/listMeta";
import { useDoc, useSave } from "../../lib/resource";
import { useSession } from "../../lib/session";

type RecordData = Record<string, unknown> & {
  company?: string; status?: string; modified?: string; docstatus?: number;
  last_reviewed_on?: string; financial_year_start?: string; financial_year_end?: string;
  notification_due_date?: string; report_due_date?: string;
  notification_filed_on?: string; report_filed_on?: string;
  change_log?: { reporting_deadline?: string; status?: string }[];
};

export default function RegisterDetail({ kind }: { kind: "ubo" | "esr" }) {
  const { name = "" } = useParams();
  const { company } = useSession();
  const ubo = kind === "ubo";
  const doctype = ubo ? DT.uboRegister : DT.esrFiling;
  const record = useDoc<RecordData>(doctype, name);
  const { spec, error, mutate } = useListViewSpec(doctype);
  const update = useSave();
  const [draft, setDraft] = useState<RecordData | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const saving = useRef(false);
  if (record.error) return <ErrorBox error={record.error} onRetry={() => record.mutate()} />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  const data = record.data;
  if (!data || !spec) return <Loading />;
  const writable = !!spec.permissions?.write && !Number(data.docstatus) && !!company && company === data.company;
  const editing = writable && !!draft;
  const status = data.status ?? "";
  const tone = status === "Overdue" ? "p-overdue" : ["Compliant", "Complete"].includes(status) ? "p-done" : "p-open";
  const next = data.change_log?.filter(row => row.status !== "Compliant" && row.reporting_deadline)
    .map(row => row.reporting_deadline!).sort()[0];

  async function save() {
    if (!draft || saving.current || !writable || !draft.modified) return;
    saving.current = true;
    setBusy(true);
    setSaveError(null);
    try {
      const saved = await update.updateDoc(doctype, name, { ...deskPayload(draft), modified: draft.modified });
      await record.mutate({ message: saved }, { revalidate: false });
      setDraft(null);
    } catch (err) {
      setSaveError(err);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title={data.company || name}
        eyebrow={<Link className="btn quiet" to={"/" + kind}>{t(ubo ? "nav.ubo" : "nav.esr")}</Link>}
        actions={<>
          <DocHistory doctype={doctype} name={name} />
          {!ubo && !editing && <LifecycleAction doctype={doctype} name={name} route="/esr"
            spec={spec} doc={data} disabled={busy} setBusy={setBusy} setError={setSaveError}
            refresh={() => record.mutate()} />}
          {editing ? <>
            <button className="btn ghost" type="button" disabled={busy}
              onClick={() => { setSaveError(null); setDraft(null); }}>{t("soc.discard")}</button>
            <button className="btn" type="button" disabled={busy} onClick={() => void save()}>
              {t(busy ? "soc.saving" : "form.save")}
            </button>
          </> : writable && <button type="button" disabled={busy} className="btn" onClick={() => setDraft(structuredClone(data))}>
            {t(ubo ? "ubo.review" : "form.edit")}
          </button>}
        </>}>
        <div className="filing-facts">
          {status && <Pill cls={tone}>{tStatus(status)}</Pill>}
          {ubo ? <>
            <span>{t("ubo.col.reviewed")} <b>{data.last_reviewed_on ? date(data.last_reviewed_on) : t("ad.ubo.never")}</b></span>
            {next && <span>{t("ubo.nextChange")} <b>{date(next)}</b></span>}
          </> : <>
            <span>{t("esr.col.year")} <b>{date(data.financial_year_start)} – {date(data.financial_year_end)}</b></span>
            {!data.notification_filed_on && data.notification_due_date && <span>{t("esr.col.notify")} <b>{date(data.notification_due_date)}</b></span>}
            {!data.report_filed_on && data.report_due_date && <span>{t("esr.col.report")} <b>{date(data.report_due_date)}</b></span>}
          </>}
        </div>
      </PageHead>
      {saveError ? <ErrorBox error={saveError} /> : null}
      <DocTabShell doctype={doctype} name={name} doc={editing ? draft : data}
        disabled={!editing || busy}
        onChange={editing ? (key, value) => setDraft(prev => prev && { ...prev, [key]: value }) : undefined} />
    </>
  );
}
