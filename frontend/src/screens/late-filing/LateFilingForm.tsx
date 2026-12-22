import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import LinkField from "../../components/LinkField";
import { Card, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import { t } from "../../i18n/strings";
import { date } from "../../lib/format";
import { DT } from "../../lib/frappe";
import { useListViewSpec } from "../../lib/listMeta";
import { useDoc, useInsert } from "../../lib/resource";
import { useSession } from "../../lib/session";

const obligations = [
  ["VAT 201", DT.vat201, "filing_due_date", "nav.vat201"],
  ["Corporate Tax", DT.ctFiling, "filing_due_date", "nav.ct"],
  ["ESR Notification", DT.esrFiling, "notification_due_date", "lf.notification"],
  ["ESR Report", DT.esrFiling, "report_due_date", "lf.report"],
] as const;

export default function LateFilingForm() {
  const nav = useNavigate();
  const { company } = useSession();
  const { spec, error, mutate } = useListViewSpec(DT.lateFiling);
  const [index, choose] = useState(0);
  const [name, select] = useState("");
  const [obligation, doctype, deadline] = obligations[index];
  const source = useDoc<Record<string, unknown>>(doctype, name);
  const insert = useInsert();
  const lock = useRef(false);
  const due = source.data?.[deadline];
  const ready = !!company && !!name && source.data?.name === name && source.data.company === company
    && typeof due === "string" && !!due && !source.error && !!spec?.permissions?.create;

  async function save() {
    if (!ready || lock.current) return;
    lock.current = true;
    try {
      const result = await insert.createDoc(DT.lateFiling, {
        company, obligation, source_doctype: doctype, source_name: name, due_date: due,
      });
      nav("/late-filings/" + encodeURIComponent(String(result.name)));
    } catch {
      // The request's translated error is rendered next to the fields.
    } finally {
      lock.current = false;
    }
  }

  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!spec) return <Loading />;
  if (!spec.permissions?.create) return <PageHead title={t("filing.unavailable")} />;
  return <>
    <PageHead title={t("lf.create")} eyebrow={<Link className="btn quiet" to="/late-filings">{t("lf.title")}</Link>}
      actions={<>
        <Link className="btn ghost" to="/late-filings">{t("soc.discard")}</Link>
        <button type="button" className="btn" disabled={!ready || insert.loading} onClick={() => void save()}>
          {t(insert.loading ? "soc.saving" : "form.save")}
        </button>
      </>} />
    <Card title={company}>
      <p className="filing-instruction">{t("lf.derived")}</p>
      <div className="filing-period">
        <Field htmlFor="obligation" label={t("lf.col.obligation")} required>
          <select id="obligation" className="ctl" value={index} disabled={insert.loading}
            onChange={e => { choose(Number(e.target.value)); select(""); insert.reset(); }}>
            {obligations.map(([value,,, label], i) => <option key={value} value={i}>{t(label)}</option>)}
          </select>
        </Field>
        <Field htmlFor="filing-source" label={t("lf.col.source")} required>
          <LinkField id="filing-source" key={obligation} doctype={doctype} filters={{company, docstatus: ["!=", 2]}}
            value={name} disabled={insert.loading} onChange={value => { select(value); insert.reset(); }} />
        </Field>
      </div>
      {source.error && <ErrorBox error={source.error} onRetry={() => source.mutate()} />}
      {name && !source.error && <p role="status">{t("txn.dueDate")} <strong>{date(typeof due === "string" ? due : null)}</strong></p>}
      {insert.error && <ErrorBox error={insert.error} />}
    </Card>
  </>;
}
