import LifecycleAction from "../compliance/LifecycleAction";
import { useGroupCompanies } from "./useGroupCompanies";
/**
 * UaeVatGroupForm — Phase 22. Create/edit UAE VAT Group.
 * Callers: App.tsx /uae-vat-groups/new, /:name/edit, /:name
 */
import { useSession } from "../../lib/session";
import { useRegister } from "../compliance/useRegister";
import { validMembers } from "../compliance/registerRules";
import TransactionTabs, { useExtraFields } from "../../components/TransactionTabs";
import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import { FormActions, FormLayout } from "../../components/form";

type Member = { _key: string; company: string; from_date: string; to_date: string; is_representative: 0 | 1 };
let _mk = 0;
const memberKey = () => `m${++_mk}`;
const blankMember = (): Member => ({ _key: memberKey(), company: "", from_date: "", to_date: "", is_representative: 0 });

export default function UaeVatGroupForm() {
  const { name = "new" } = useParams();
  const session = useSession();
  const { key } = useLocation();
  const { request, canCreate, companies } = useGroupCompanies();
  if (request.error) return <ErrorBox error={request.error} onRetry={() => request.mutate()} />;
  if (!request.data) return <Loading />;
  if (name === "new") {
    if (!canCreate) return <Card title={t("uvg.title")}>
      <p>{t("uvg.scope")}</p>
      <Link className="btn ghost" to="/uae-vat-groups">{t("common.back")}</Link>
    </Card>;
  }
  return <Register key={JSON.stringify([session.company, name, key])} name={name} companies={companies.map(c => c.name)} />;
}

function Register({ name, companies }: { name: string; companies: string[] }) {
  const { lifecycle, persistDraft, session, nav, spec, specError, retrySpec, existing, isNew, editable, save, revision, loaded, setLoaded, busy, saveError } =
    useRegister(DT.uaeVatGroup, name, "/uae-vat-groups");
  const extra = useExtraFields();
  const [form, setForm] = useState({ representative_company: session.company || "", title: "", group_trn: "", election_date: "", notes: "" });
  const [members, setMembers] = useState<Member[]>(() => [{ ...blankMember(), company: form.representative_company, is_representative: 1 }, blankMember()]);
  useEffect(() => {
    const d = existing.data as Record<string, unknown> | undefined;
    if (!d || loaded) return;
    setForm({ representative_company: String(d.representative_company || ""), title: String(d.title || ""), group_trn: String(d.group_trn || ""), election_date: String(d.election_date || ""), notes: String(d.notes || "") });
    const rows = (d.members as { company?: string; from_date?: string; to_date?: string; is_representative?: number }[] | undefined) ?? [];
    setMembers(rows.length ? rows.map((r) => ({ _key: memberKey(), company: r.company || "", from_date: r.from_date || "", to_date: r.to_date || "", is_representative: r.is_representative ? 1 : 0 })) : [blankMember()]);
    revision.current = d.modified;
    setLoaded(true);
  }, [existing.data, loaded]);

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const remaining = companies.filter(company => !members.some(row => row.company === company));
  const ready = editable && members.every(row => companies.includes(row.company)) && form.representative_company === session.company && !!form.group_trn.trim() && !!form.election_date && validMembers(form.representative_company, members);
  const payload = {
    ...extra.payload,
    ...form,
    members: members.map(({ _key: _drop, ...m }) => m),
  };

  if (specError) return <ErrorBox error={specError} onRetry={() => retrySpec()} />;
  if (!spec) return <Loading />;
  if (isNew && !editable) return <PageHead title={t("filing.unavailable")} />;
  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const action = !isNew && existing.data && <LifecycleAction {...lifecycle} spec={spec}
    disabled={busy || (!Number(existing.data.docstatus) && !ready)}
    saveDraft={editable ? () => persistDraft(payload) : undefined} />;

  return (
    <>
      <PageHead actions={editable ? (
        <FormActions extra={action} busy={busy} ready={ready}
          onSave={() => void save(ready, payload)}
          onDiscard={() => nav(isNew ? "/uae-vat-groups" : `/uae-vat-groups/${encodeURIComponent(name)}`)} />
      ) : action}
        eyebrow={<button type="button" className="btn quiet" onClick={() => nav("/uae-vat-groups")}>{t("uvg.title")}</button>}
        title={isNew ? t("uvg.new") : (form.representative_company || name)}
      />
      {saveError ? <ErrorBox error={saveError} /> : null}
      <TransactionTabs
        doctype={DT.uaeVatGroup}
        name={isNew ? "" : name}
        doc={{ ...(existing.data as Record<string, unknown>), ...form }}
        managed={[...Object.keys(form), "members"]}
        extra={extra}
        busy={busy || !editable}
      >
      <fieldset className="register-fields" disabled={busy || !editable}>
      <FormLayout>
        <Card>
          <div className="fg">
            <Field htmlFor="register-representative_company" label={t("uvg.col.representative")} required><input id="register-representative_company" className="ctl" value={form.representative_company} readOnly /></Field>
            <Field htmlFor="register-title" label={t("uvg.groupTitle")}>
              <input id="register-title" className="ctl" value={form.title} onChange={e => set("title", e.target.value)} />
            </Field>
            <Field htmlFor="register-group_trn" label={t("uvg.col.trn")} required><input id="register-group_trn" className="ctl" value={form.group_trn} onChange={(e) => set("group_trn", e.target.value)} /></Field>
            <Field htmlFor="register-election_date" label={t("uvg.col.electionDate")} required><input id="register-election_date" className="ctl" type="date" value={form.election_date} onChange={(e) => set("election_date", e.target.value)} /></Field>
            <Field htmlFor="register-notes" label={t("ucd.col.notes")}><textarea id="register-notes" className="ctl" rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
          </div>
        </Card>
        <Card title={t("uvg.members")}>
          <div className="group-members">
            {members.map((m) => (
              <div className="group-member" key={m._key}>
                <Field label={t(m.is_representative ? "uvg.col.representative" : "coa.company")} htmlFor={m._key} required>
                  {m.is_representative
                    ? <input className="ctl" id={m._key} readOnly value={m.company} />
                    : <select id={m._key} className="ctl" value={m.company} required
                        onChange={(event) => {
                          const company = event.target.value;
                          setMembers(rows => rows.map(row => row._key === m._key ? { ...row, company } : row));
                        }}>
                        <option value="">{t("uvg.choose")}</option>
                        {m.company && <option value={m.company}>{m.company}</option>}
                        {remaining.map(company => <option key={company} value={company}>{company}</option>)}
                      </select>}
                </Field>
                <Field htmlFor={m._key + "-from_date"} label={t("uvg.memberFrom")} required>
                  <input id={m._key + "-from_date"} className="ctl" type="date" value={m.from_date} onChange={(e) => setMembers((rows) => rows.map((r) => r._key === m._key ? { ...r, from_date: e.target.value } : r))} />
                </Field>
                <Field htmlFor={m._key + "-to_date"} label={t("uvg.memberTo")}>
                  <input id={m._key + "-to_date"} className="ctl" type="date" value={m.to_date} onChange={(e) => setMembers((rows) => rows.map((r) => r._key === m._key ? { ...r, to_date: e.target.value } : r))} />
                </Field>
                {!m.is_representative && <button type="button" className="btn quiet" onClick={() => setMembers(rows => rows.filter(row => row._key !== m._key))}>{t("mop.removeRow")}</button>}
              </div>
            ))}
            <div className="group-actions">
            {!validMembers(form.representative_company, members) && <p role="status">{t("uvg.check")}</p>}
            <button type="button" className="btn quiet" disabled={!remaining.length || members.some(row => !row.company)} onClick={() => setMembers((rows) => [...rows, blankMember()])}>{t("uvg.add")}</button>
            </div>
          </div>
        </Card>
      </FormLayout>
      </fieldset>
      </TransactionTabs>
    </>
  );
}
