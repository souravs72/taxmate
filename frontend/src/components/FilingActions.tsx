import { useRef, useState } from "react";
import LifecycleAction from "../screens/compliance/LifecycleAction";
import { useListViewSpec } from "../lib/listMeta";
import DeskControl from "./DeskControl";
import { useDocLayout } from "../lib/docLayout";
import { useSave } from "../lib/resource";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import { t } from "../i18n/strings";
import { DT, METHOD } from "../lib/frappe";
import { useSession } from "../lib/session";
import { canSubmitSales } from "../lib/roles";
import { ErrorBox } from "./ui";

const sourceKeys = ["income_source", "evidence", "net_income", "paid", "claimed"] as const;
type CreditSource = Partial<Record<typeof sourceKeys[number], string | number>> & { credit_limit?: number };

export type FilingState = {
  credit_sources?: CreditSource[];
  name: string;
  modified?: string;
  company?: string;
  docstatus?: number;
  amended_from?: string;
  elect_qfzp?: number;
  include_group_members?: number;
  annual_method?: string;
  multinational?: number;
  scope_confirmed?: number;
  interest_test?: number;
  group_test?: number;
  fund_test?: number;
  fund_kind?: string;
  prepared_by?: string;
  reviewed_by?: string;
  authority_reference?: string;
  authority_date?: string;
  authority_receipt?: string;
  correction_authorization?: string;
};

export function FilingActions({ doctype, doc, reload, dirty }: {
  doctype: string; doc: FilingState; reload: () => Promise<unknown>; dirty?: boolean;
}) {
  const session = useSession();
  const locked = useRef(false);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [exported, setExported] = useState(false);
  const { spec, error: specError, mutate: retrySpec } = useListViewSpec(doctype);
  const act = useFrappePostCall("taxmate.uae.filing.act");
  const review = useFrappePostCall("taxmate.uae.filing.review");
  const [changes, setChanges] = useState<Record<string, unknown>>({});
  const { layout } = useDocLayout(doctype);
  const save = useSave();
  const files = useFrappeGetCall<{message: {files: {file_name: string; file_url: string; is_private: number; accountant_pack?: boolean}[]}}>(
    METHOD.attachments, { doctype, name: doc.name }, `attachments-${doctype}-${doc.name}`,
  );
  const receipts = files.data?.message.files.filter(file => file.is_private && !file.accountant_pack) ?? [];
  const draft = doc.docstatus === 0;
  const updated = Object.keys(changes).length > 0;
  const values = { ...doc, ...changes };
  const sources = (changes.credit_sources ?? doc.credit_sources ?? []) as CreditSource[];
  function relevant(key: string) {
    if (key === "correction_authorization") return !draft;
    if (key === "correction_reason") return !!doc.amended_from;
    if (key === "elimination_reference") return !!doc.include_group_members;
    if (key === "scope_reference" || key === "business_turnover") return !!Number(values.scope_confirmed);
    if (key === "net_interest" || key === "adjusted_ebitda") return !!Number(values.interest_test);
    if (["group_count", "group_audit", "eliminate_revenue", "eliminate_expenses", "audited_revenue", "audited_expenses", "group_confirmed"].includes(key)) return !!Number(values.group_test);
    if (key.startsWith("fund_") && key !== "fund_test") {
      if (!Number(values.fund_test)) return false;
      if (["fund_investors", "fund_rights", "fund_influence", "fund_property_pct"].includes(key)) return values.fund_kind === "Qualifying investment fund";
      return true;
    }
    if (key === "dmtt_years") return !!Number(values.multinational);
    if (key.startsWith("qfzp_")) return !!doc.elect_qfzp;
    if (key.startsWith("annual_") && key !== "annual_method") {
      if (!values.annual_method || values.annual_method === "Not due") return false;
      if (key === "annual_end" || key === "annual_adjustment") return true;
      return (key === "annual_special") === (values.annual_method === "Specialist schedule");
    }
    return true;
  }
  const controls = layout?.tabs.flatMap(tab => tab.sections?.flatMap(section => section.columns.flat()) ?? [])
    .filter(field => (draft || field.allow_on_submit) && relevant(field.fieldname) && [
      "eligibility_reference", "history_verified", "prior_revenue", "qfzp_review", "qfzp_total",
      "loss_available", "multinational", "dmtt_years",
      "scope_confirmed", "scope_reference", "business_turnover", "interest_test", "net_interest", "adjusted_ebitda",
      "fund_test", "fund_kind", "fund_statement", "fund_investors", "fund_rights", "fund_influence", "fund_property_pct", "fund_distribution", "fund_net", "fund_property_income", "fund_checked",
      "group_test", "group_count", "group_audit", "eliminate_revenue", "eliminate_expenses", "audited_revenue", "audited_expenses", "group_confirmed",
      "ct_analysis", "specialist_required", "qfzp_nonqualifying", "qfzp_taxable", "loss_relief", "tax_credit", "elimination_reference",
      "input_review", "input_confirmed", "annual_method", "annual_end", "annual_eligible", "annual_ineligible",
      "annual_residual", "annual_claimed", "annual_actual", "annual_special", "annual_adjustment",
      "correction_reason", "correction_authorization", "authority_reference", "authority_date", "settlement_date", "settlement_reference",
    ].includes(field.fieldname));
  function change(key: string, value: unknown) {
    setChanges(previous => ({
      ...previous, [key]: value,
      ...(key === "interest_test" && !Number(value) ? { net_interest: 0, adjusted_ebitda: 0 } : {}),
      ...(key === "scope_confirmed" && !Number(value) ? { scope_reference: "", business_turnover: 0 } : {}),
    }));
  }
  const pending = working || save.loading || act.loading || review.loading;
  const busy = updated || pending || dirty || !doc.modified;
  const canApprove = canSubmitSales(session.roles);
  const proof = doc.authority_reference && doc.authority_date && receipts.some(file => file.file_url === doc.authority_receipt);
  async function run(action: "generate" | "export" | "review" | "confirm") {
    if (busy || locked.current) return;
    if (action === "confirm" && !window.confirm(t("filing.confirm"))) return;
    if (action === "generate" && (doc.reviewed_by || doc.authority_receipt) && !window.confirm(t("filing.reset"))) return;
    const args = { doctype, name: doc.name, modified: doc.modified };
    act.reset();
    review.reset();
    locked.current = true;
    setWorking(true);
    setFailure(null);
    setExported(false);
    try {
      if (action === "review") await review.call(args);
      else await act.call({ ...args, action });
      if (action === "export") {
        await files.mutate();
        setExported(true);
      }
      await reload();
    } catch (error) {
      setFailure(error);
    } finally {
      locked.current = false;
      setWorking(false);
    }
  }

  const correction = doc.docstatus === 1 || doc.docstatus === 2;
  const needsReference = doc.docstatus === 1 && !doc.correction_authorization?.trim();
  const actions = correction && <>
    {specError ? <ErrorBox error={specError} onRetry={() => retrySpec()} /> : spec &&
      <LifecycleAction doctype={doctype} name={doc.name} spec={spec} doc={doc} refresh={reload}
        route={doctype === DT.ctFiling ? "/ct-filings" : "/vat-201"}
        disabled={busy || needsReference} setBusy={setWorking} setError={setFailure} />}
    {needsReference && <p className="sub">{t("filing.correctFirst")}</p>}
  </>;
  return (
    <section aria-live="polite" aria-busy={pending}>
      {actions}
      {failure ? <ErrorBox error={failure} /> : null}
      {exported && <p role="status">{t("filing.attached")}</p>}
      {doc.docstatus !== 2 && <>
      {draft && <p className="sub">{doc.prepared_by ? <>
        {t("filing.by")} {doc.prepared_by} · {doc.reviewed_by
          ? <>{t("filing.reviewer")} {doc.reviewed_by} · {t("filing.receipt")}</>
          : t("filing.waiting")}
      </> : t("filing.unverified")}</p>}
      <details className="card cbody">
        <summary style={{ minHeight: 44, lineHeight: "44px", cursor: "pointer" }}>{t("filing.details")}</summary>
        <div className="fg">
          {controls?.map(field => <DeskControl key={field.fieldname} field={field} doc={values} onChange={change} disabled={pending} />)}
          {draft && <label>{t("filing.receipt")}
            <select className="ctl" value={String(values.authority_receipt ?? "")} onChange={e => change("authority_receipt", e.target.value)}>
              <option value="">—</option>
              {receipts.map(f =>
                <option key={f.file_url} value={f.file_url}>{f.file_name}</option>)}
            </select>
          </label>}
        </div>
        {doctype === DT.ctFiling && (draft || sources.length > 0) && (
          <fieldset disabled={pending} style={{ minWidth: 0, border: 0, padding: 0, marginBlock: 16 }}>
            <legend>{t("ftc.title")}</legend>
            {draft && <p className="sub">{t("ftc.help")}</p>}
            {sources.map((row, i) => (
              <fieldset key={i} style={{ minWidth: 0, marginBlock: 12, border: 0, padding: 0 }}>
                <legend>{t("ftc.title")} {i + 1}</legend>
                <div className="fg">
                  {sourceKeys.map(key => {
                    const numeric = !["income_source", "evidence"].includes(key);
                    return <label key={key}>{t(`ftc.${key}`)}
                      <input className="ctl" style={{ minHeight: 44 }} readOnly={!draft} type={numeric ? "number" : "text"}
                        step={numeric ? "0.01" : undefined} min={numeric ? 0 : undefined}
                        value={row[key] ?? ""} onChange={e => change("credit_sources", sources.map((source, index) =>
                          index === i ? { ...source, [key]: e.target.value } : source))} />
                    </label>;
                  })}
                </div>
                {doc.prepared_by && !updated && <p>{t("ftc.limit")} · {row.credit_limit}</p>}
                {draft && <button type="button" className="btn quiet" style={{ minHeight: 44, marginBlock: 8 }}
                  onClick={() => change("credit_sources", sources.filter((_, index) => index !== i))}>{t("ftc.remove")} {i + 1}</button>}
              </fieldset>
            ))}
            {draft && <button type="button" className="btn ghost" style={{ minHeight: 44 }}
              onClick={() => change("credit_sources", [...sources, { claimed: 0 }])}>{t("ftc.add")}</button>}
          </fieldset>
        )}
        <button type="button" className="btn" disabled={!updated || pending || dirty || !doc.modified}
          onClick={() => void save.updateDoc(doctype, doc.name, { ...changes, modified: doc.modified })
            .then(() => { setChanges({}); return reload(); }).catch(() => undefined)}>{t("common.save")}</button>
        {files.error && <ErrorBox error={files.error} onRetry={() => files.mutate()} />}
        {save.error && <ErrorBox error={save.error} />}
      </details>
      {draft && <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBlock: 12 }}>
        {doctype === DT.ctFiling && doc.company && <a className="btn quiet" href={`/taxmate/ct-settings/${encodeURIComponent(doc.company)}`} target="_blank" rel="noreferrer">{t("filing.settings")}</a>}
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void run("generate")}>{t("filing.generate")}</button>
        {doc.prepared_by && <button type="button" className="btn ghost" disabled={busy} onClick={() => void run("export")}>{t("filing.export")}</button>}
        {canApprove && doc.prepared_by && doc.prepared_by !== session.user && !doc.reviewed_by &&
          <button type="button" className="btn" disabled={busy} onClick={() => void run("review")}>{t("filing.approve")}</button>}
        {canApprove && doc.reviewed_by &&
          <button type="button" className="btn" disabled={busy || !proof} onClick={() => void run("confirm")}>{t("filing.record")}</button>}
      </div>}
      </>}
    </section>
  );
}
