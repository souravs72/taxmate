/**
 * UaeRelatedPartyForm — Phase 22. Create/edit UAE CT Related Party.
 * Callers: App.tsx /uae-related-parties/new, /uae-related-parties/:name/edit, /uae-related-parties/:name
 */
import { useSession } from "../../lib/session";
import { useRegister } from "../compliance/useRegister";
import LinkField from "../../components/LinkField";
import TransactionTabs, { useExtraFields } from "../../components/TransactionTabs";
import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import { FormActions, FormLayout } from "../../components/form";

const PARTY_TYPES = ["Customer", "Supplier"];
const RELATIONSHIPS = ["Parent", "Subsidiary", "Associate", "Joint Venture", "Other Related Party"];

export default function UaeRelatedPartyForm() {
  const { name = "new" } = useParams();
  const session = useSession();
  const { key } = useLocation();
  return <Register key={JSON.stringify([session.company, name, key])} name={name} />;
}

function Register({ name }: { name: string }) {
  const { session, nav, spec, specError, retrySpec, existing, isNew, editable, save, revision, loaded, setLoaded, busy, saveError } =
    useRegister(DT.uaeRelatedParty, name, "/uae-related-parties");
  const extra = useExtraFields();
  const [form, setForm] = useState({ company: session.company || "", party_type: "Customer", party: "", relationship: "Other Related Party", documentation_complete: 0 });
  useEffect(() => {
    const d = existing.data as Record<string, unknown> | undefined;
    if (!d || loaded) return;
    setForm({ company: String(d.company || ""), party_type: String(d.party_type || "Customer"), party: String(d.party || ""), relationship: String(d.relationship || ""), documentation_complete: Number(d.documentation_complete || 0) });
    revision.current = d.modified;
    setLoaded(true);
  }, [existing.data, loaded]);

  const set = (k: keyof typeof form, v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const ready = editable && form.company === session.company && !!form.party && PARTY_TYPES.includes(form.party_type);

  if (specError) return <ErrorBox error={specError} onRetry={() => retrySpec()} />;
  if (!spec) return <Loading />;
  if (isNew && !editable) return <PageHead title={t("filing.unavailable")} />;
  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  return (
    <>
      <PageHead
        eyebrow={<button type="button" className="btn quiet" onClick={() => nav("/uae-related-parties")}>{t("urp.title")}</button>}
        title={isNew ? t("urp.new") : (form.party || name)}
      />
      {saveError ? <ErrorBox error={saveError} /> : null}
      <TransactionTabs
        doctype={DT.uaeRelatedParty}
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
            <Field htmlFor="register-company" label={t("urp.col.company")} required><input id="register-company" className="ctl" value={form.company} readOnly /></Field>
            <Field htmlFor="register-party_type" label={t("urp.col.partyType")} required><select id="register-party_type" className="ctl" value={form.party_type} onChange={(e) => setForm({ ...form, party_type: e.target.value, party: "" })}>{PARTY_TYPES.map((p) => <option key={p}>{p}</option>)}</select></Field>
            <Field htmlFor="register-party" label={t("urp.col.party")} required><LinkField id="register-party" key={form.party_type} doctype={form.party_type} filters={{ custom_company: session.company }} value={form.party} onChange={(v) => set("party", v)} /></Field>
            <Field htmlFor="register-relationship" label={t("urp.col.relationship")}><select id="register-relationship" className="ctl" value={form.relationship} onChange={(e) => set("relationship", e.target.value)}>{RELATIONSHIPS.map((r) => <option key={r}>{r}</option>)}</select></Field>
            <Field label={t("urp.docComplete")}>
              <label className="check-label">
                <input type="checkbox" checked={!!form.documentation_complete} onChange={(e) => set("documentation_complete", e.target.checked ? 1 : 0)} />
                {t("urp.docCompleteLabel")}
              </label>
            </Field>
          </div>
        </Card>
        {editable && <FormActions onSave={() => void save(ready, { ...extra.payload, ...form })} onDiscard={() => nav(isNew ? "/uae-related-parties" : `/uae-related-parties/${encodeURIComponent(name)}`)} busy={busy} ready={ready} />}
      </FormLayout>
      </fieldset>
      </TransactionTabs>
    </>
  );
}
