import LifecycleAction from "../compliance/LifecycleAction";
/**
 * UaeCustomsForm — Phase 22. Create/edit UAE Customs Declaration.
 * Callers: App.tsx /uae-customs-declarations/new, /:name/edit, /:name
 */
import { useSession } from "../../lib/session";
import { useRegister } from "../compliance/useRegister";
import TransactionTabs, { useExtraFields } from "../../components/TransactionTabs";
import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";
import { Card, CheckField, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import LinkField from "../../components/LinkField";
import { FormActions, FormLayout } from "../../components/form";

export default function UaeCustomsForm() {
  const { name = "new" } = useParams();
  const session = useSession();
  const { key } = useLocation();
  return <Register key={JSON.stringify([session.company, name, key])} name={name} />;
}

function Register({ name }: { name: string }) {
  const { lifecycle, persistDraft, session, nav, spec, specError, retrySpec, existing, isNew, editable, save, revision, loaded, setLoaded, busy, saveError } =
    useRegister(DT.uaeCustoms, name, "/uae-customs-declarations");
  const extra = useExtraFields();
  const [form, setForm] = useState({ company: session.company || "", posting_date: "", declaration_number: "", supplier: "", purchase_invoice: "", taxable_amount: "", vat_amount: "", notes: "", is_adjustment: 0 as 0 | 1, landed_cost_voucher: "" });
  useEffect(() => {
    const d = existing.data as Record<string, unknown> | undefined;
    if (!d || loaded) return;
    setForm({ company: String(d.company || ""), posting_date: String(d.posting_date || ""), declaration_number: String(d.declaration_number || ""), supplier: String(d.supplier || ""), purchase_invoice: String(d.purchase_invoice || ""), taxable_amount: String(d.taxable_amount ?? ""), vat_amount: String(d.vat_amount ?? ""), notes: String(d.notes || ""), is_adjustment: d.is_adjustment ? 1 : 0, landed_cost_voucher: String(d.landed_cost_voucher || "") });
    revision.current = d.modified;
    setLoaded(true);
  }, [existing.data, loaded]);

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const ready = editable && form.company === session.company && !!form.posting_date && !!form.declaration_number.trim() && !!form.taxable_amount && !!form.vat_amount;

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
          onDiscard={() => nav(isNew ? "/uae-customs-declarations" : `/uae-customs-declarations/${encodeURIComponent(name)}`)} />
      ) : action} eyebrow={<button type="button" className="btn quiet" onClick={() => nav("/uae-customs-declarations")}>{t("ucd.title")}</button>} title={isNew ? t("ucd.new") : name} />
      {saveError ? <ErrorBox error={saveError} /> : null}
      <TransactionTabs
        doctype={DT.uaeCustoms}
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
            <Field htmlFor="register-company" label={t("ucd.col.company")} required><input id="register-company" className="ctl" value={form.company} readOnly /></Field>
            <Field htmlFor="register-posting_date" label={t("ucd.col.date")} required><input id="register-posting_date" className="ctl" type="date" value={form.posting_date} onChange={(e) => set("posting_date", e.target.value)} /></Field>
            <Field htmlFor="register-declaration_number" label={t("ucd.col.declNo")} required><input id="register-declaration_number" className="ctl" value={form.declaration_number} onChange={(e) => set("declaration_number", e.target.value)} /></Field>
            <Field htmlFor="register-supplier" label={t("ucd.col.supplier")}><LinkField id="register-supplier" doctype="Supplier" filters={{ custom_company: session.company }} value={form.supplier} onChange={(v) => set("supplier", v)} /></Field>
            <Field htmlFor="register-purchase_invoice" label={t("ucd.col.invoice")}><LinkField id="register-purchase_invoice" doctype="Purchase Invoice" filters={{ company: session.company }} value={form.purchase_invoice} onChange={(v) => set("purchase_invoice", v)} /></Field>
            <Field htmlFor="register-taxable_amount" label={t("ucd.col.taxable")} required><input id="register-taxable_amount" className="ctl" type="number" value={form.taxable_amount} onChange={(e) => set("taxable_amount", e.target.value)} /></Field>
            <Field htmlFor="register-vat_amount" label={t("ucd.col.vat")} required><input id="register-vat_amount" className="ctl" type="number" value={form.vat_amount} onChange={(e) => set("vat_amount", e.target.value)} /></Field>
            <Field htmlFor="register-notes" label={t("ucd.col.notes")}><textarea id="register-notes" className="ctl" value={form.notes} onChange={(e) => set("notes", e.target.value)} rows={3} /></Field>
            <CheckField label={t("ucd.adjustment")} checked={!!form.is_adjustment} onChange={(on) => setForm((f) => ({ ...f, is_adjustment: on ? 1 : 0 }))} />
            <Field htmlFor="register-landed_cost_voucher" label={t("ucd.landed")}>
              <LinkField id="register-landed_cost_voucher" doctype={DT.landedCostVoucher} value={form.landed_cost_voucher} onChange={(v) => setForm((f) => ({ ...f, landed_cost_voucher: v }))} />
            </Field>
          </div>
        </Card>
      </FormLayout>
      </fieldset>
      </TransactionTabs>
    </>
  );
}
