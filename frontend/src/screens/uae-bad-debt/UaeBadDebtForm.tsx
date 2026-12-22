import LifecycleAction from "../compliance/LifecycleAction";
/**
 * UaeBadDebtForm — Phase 22. Create/edit UAE Bad Debt Relief.
 * Callers: App.tsx /uae-bad-debt-relief/new, /:name/edit, /:name
 */
import { useSession } from "../../lib/session";
import { useRegister } from "../compliance/useRegister";
import LinkField from "../../components/LinkField";
import TransactionTabs, { useExtraFields } from "../../components/TransactionTabs";
import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { useFrappeGetCall } from "frappe-react-sdk";
import { DT, METHOD } from "../../lib/frappe";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import { FormActions, FormLayout } from "../../components/form";

export default function UaeBadDebtForm() {
  const { name = "new" } = useParams();
  const session = useSession();
  const { key } = useLocation();
  return <Register key={JSON.stringify([session.company, name, key])} name={name} />;
}

function Register({ name }: { name: string }) {
  const { lifecycle, persistDraft, session, nav, spec, specError, retrySpec, existing, isNew, editable, save, revision, loaded, setLoaded, busy, saveError } =
    useRegister(DT.uaeBadDebt, name, "/uae-bad-debt-relief");
  const extra = useExtraFields();
  const doctype = DT.uaeBadDebt;
  type Evidence = { file_name: string; file_url: string; is_private: number };
  const files = useFrappeGetCall<{ message: { files: Evidence[] } }>(
    METHOD.attachments, { doctype, name }, isNew ? null : `attachments-${doctype}-${name}`,
  );
  const evidence = files.data?.message.files.filter(file => file.is_private && file.file_url) ?? [];
  const [form, setForm] = useState({ company: session.company || "", sales_invoice: "", due_date: "", write_off_date: "", taxable_amount: "", vat_amount: "", evidence: "", notes: "" });
  useEffect(() => {
    const d = existing.data as Record<string, unknown> | undefined;
    if (!d || loaded) return;
    setForm({ company: String(d.company || ""), sales_invoice: String(d.sales_invoice || ""), due_date: String(d.due_date || ""), write_off_date: String(d.write_off_date || ""), taxable_amount: String(d.taxable_amount ?? ""), vat_amount: String(d.vat_amount ?? ""), evidence: String(d.evidence || ""), notes: String(d.notes || "") });
    revision.current = d.modified;
    setLoaded(true);
  }, [existing.data, loaded]);

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const ready = editable && form.company === session.company && !!form.sales_invoice && !!form.due_date && !!form.write_off_date && !!form.taxable_amount && !!form.vat_amount;

  const hasEvidence = evidence.some(file => file.file_url === form.evidence);
  if (specError) return <ErrorBox error={specError} onRetry={() => retrySpec()} />;
  if (!spec) return <Loading />;
  if (isNew && !editable) return <PageHead title={t("filing.unavailable")} />;
  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const action = !isNew && existing.data && <LifecycleAction {...lifecycle} spec={spec}
    disabled={busy || (!Number(existing.data.docstatus) && (!ready || !hasEvidence))}
    saveDraft={editable ? () => persistDraft({ ...extra.payload, ...form }) : undefined} />;

  return (
    <>
      <PageHead actions={editable ? (
        <FormActions extra={action} busy={busy} ready={ready}
          onSave={() => void save(ready, { ...extra.payload, ...form })}
          onDiscard={() => nav(isNew ? "/uae-bad-debt-relief" : `/uae-bad-debt-relief/${encodeURIComponent(name)}`)} />
      ) : action} eyebrow={<button type="button" className="btn quiet" onClick={() => nav("/uae-bad-debt-relief")}>{t("ubd.title")}</button>} title={isNew ? t("ubd.new") : name} />
      {saveError ? <ErrorBox error={saveError} /> : null}
      <TransactionTabs
        doctype={DT.uaeBadDebt}
        name={isNew ? "" : name}
        doc={{ ...(existing.data as Record<string, unknown>), ...form }}
        managed={Object.keys(form)}
        extra={extra}
        busy={busy || !editable}
      >
      <fieldset className="register-fields" disabled={busy || !editable}>
      <FormLayout>
        <Card>
          <div className="fg">
            <Field htmlFor="register-company" label={t("ubd.col.company")} required><input id="register-company" className="ctl" value={form.company} readOnly /></Field>
            <Field htmlFor="register-sales_invoice" label={t("ubd.col.invoice")} required><LinkField id="register-sales_invoice" doctype="Sales Invoice" filters={{ company: session.company, docstatus: 1 }} value={form.sales_invoice} onChange={(v) => set("sales_invoice", v)} /></Field>
            <Field htmlFor="register-due_date" label={t("ubd.col.dueDate")} required><input id="register-due_date" className="ctl" type="date" value={form.due_date} onChange={(e) => set("due_date", e.target.value)} /></Field>
            <Field htmlFor="register-write_off_date" label={t("ubd.col.writeOffDate")} required><input id="register-write_off_date" className="ctl" type="date" value={form.write_off_date} onChange={(e) => set("write_off_date", e.target.value)} /></Field>
            <Field htmlFor="register-taxable_amount" label={t("ubd.col.taxable")} required><input id="register-taxable_amount" className="ctl" type="number" value={form.taxable_amount} onChange={(e) => set("taxable_amount", e.target.value)} /></Field>
            <Field htmlFor="register-vat_amount" label={t("ubd.col.vat")} required><input id="register-vat_amount" className="ctl" type="number" value={form.vat_amount} onChange={(e) => set("vat_amount", e.target.value)} /></Field>
            <Field htmlFor="register-notes" label={t("ubd.col.notes")}><textarea id="register-notes" className="ctl" value={form.notes} onChange={(e) => set("notes", e.target.value)} rows={3} /></Field>
          </div>
        </Card>
        <Card title={t("ubd.evidence")}>
          {editable && <p className="compliance-note">{t(isNew ? "ubd.saveFirst" : "ubd.prepare")}</p>}
          {!isNew && (files.error
            ? <ErrorBox error={files.error} onRetry={() => files.mutate()} />
            : <Field htmlFor="claim-file" label={t("ubd.file")}>
                <select id="claim-file" className="ctl" value={hasEvidence ? form.evidence : ""}
                  onChange={e => set("evidence", e.target.value)}>
                  <option value="">{t("ubd.pick")}</option>
                  {evidence.map(file => <option key={file.file_url} value={file.file_url}>{file.file_name}</option>)}
                </select>
              </Field>)}
        </Card>
      </FormLayout>
      </fieldset>
      </TransactionTabs>
    </>
  );
}
