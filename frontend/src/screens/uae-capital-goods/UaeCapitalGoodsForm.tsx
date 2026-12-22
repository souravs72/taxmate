import LifecycleAction from "../compliance/LifecycleAction";
/**
 * UaeCapitalGoodsForm — Phase 22. Create/edit UAE Capital Goods Adjustment.
 * Callers: App.tsx /uae-capital-goods-adjustments/new, /:name/edit, /:name
 */
import { useSession } from "../../lib/session";
import { useRegister } from "../compliance/useRegister";
import { validPeriod } from "../compliance/registerRules";
import TransactionTabs, { useExtraFields } from "../../components/TransactionTabs";
import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import { FormActions, FormLayout } from "../../components/form";

export default function UaeCapitalGoodsForm() {
  const { name = "new" } = useParams();
  const session = useSession();
  const { key } = useLocation();
  return <Register key={JSON.stringify([session.company, name, key])} name={name} />;
}

function Register({ name }: { name: string }) {
  const { lifecycle, persistDraft, session, nav, spec, specError, retrySpec, existing, isNew, editable, save, revision, loaded, setLoaded, busy, saveError } =
    useRegister(DT.uaeCapitalGoods, name, "/uae-capital-goods-adjustments");
  const extra = useExtraFields();
  const [form, setForm] = useState({ company: session.company || "", period_start: "", period_end: "", notes: "" });
  useEffect(() => {
    const d = existing.data as Record<string, unknown> | undefined;
    if (!d || loaded) return;
    setForm({ company: String(d.company || ""), period_start: String(d.period_start || ""), period_end: String(d.period_end || ""), notes: String(d.notes || "") });
    revision.current = d.modified;
    setLoaded(true);
  }, [existing.data, loaded]);

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const ready = editable && form.company === session.company && validPeriod(form.period_start, form.period_end);

  if (specError) return <ErrorBox error={specError} onRetry={() => retrySpec()} />;
  if (!spec) return <Loading />;
  if (isNew && !editable) return <PageHead title={t("filing.unavailable")} />;
  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const action = !isNew && existing.data && <LifecycleAction {...lifecycle} spec={spec}
    disabled={busy || (!Number(existing.data.docstatus) && !ready)}
    saveDraft={editable ? () => persistDraft({ ...extra.payload, ...form }) : undefined} />;

  return (
    <>
      <PageHead actions={editable ? (
        <FormActions extra={action} busy={busy} ready={ready}
          onSave={() => void save(ready, { ...extra.payload, ...form })}
          onDiscard={() => nav(isNew ? "/uae-capital-goods-adjustments" : `/uae-capital-goods-adjustments/${encodeURIComponent(name)}`)} />
      ) : action} eyebrow={<button type="button" className="btn quiet" onClick={() => nav("/uae-capital-goods-adjustments")}>{t("ucg.title")}</button>} title={isNew ? t("ucg.new") : name} />
      {saveError ? <ErrorBox error={saveError} /> : null}
      <TransactionTabs
        doctype={DT.uaeCapitalGoods}
        name={isNew ? "" : name}
        doc={{ ...(existing.data as Record<string, unknown>), ...form }}
        managed={[...Object.keys(form), "adjustment_amount", "adjustment_vat"]}
        extra={extra}
        busy={busy || !editable}
      >
      <fieldset className="register-fields" disabled={busy || !editable}>
      <FormLayout>
        <Card>
          <p>{t("ucg.calculated")}</p>
          {form.period_end && form.period_start > form.period_end && <p role="alert">{t("filing.dateOrder")}</p>}
          <div className="fg">
            <Field htmlFor="register-company" label={t("ucg.col.company")} required><input id="register-company" className="ctl" value={form.company} readOnly /></Field>
            <Field htmlFor="register-period_start" label={t("ucg.col.periodStart")} required><input id="register-period_start" className="ctl" type="date" value={form.period_start} onChange={(e) => set("period_start", e.target.value)} /></Field>
            <Field htmlFor="register-period_end" label={t("ucg.col.periodEnd")} required><input id="register-period_end" className="ctl" type="date" value={form.period_end} onChange={(e) => set("period_end", e.target.value)} /></Field>
            <Field label={t("ucg.col.amount")}><output>{String(existing.data?.adjustment_amount ?? "—")}</output></Field>
            <Field label={t("ucg.col.vatAdj")}><output>{String(existing.data?.adjustment_vat ?? "—")}</output></Field>
            <Field htmlFor="register-notes" label={t("ucg.col.notes")}><textarea id="register-notes" className="ctl" value={form.notes} onChange={(e) => set("notes", e.target.value)} rows={3} /></Field>
          </div>
        </Card>
      </FormLayout>
      </fieldset>
      </TransactionTabs>
    </>
  );
}
