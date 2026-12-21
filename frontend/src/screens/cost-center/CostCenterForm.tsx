/**
 * CostCenterForm — Phase 3.
 * Callers: App.tsx /cost-centers/new, /cost-centers/:name/edit
 * API: taxmate.api.resource.insert / save on "Cost Center" (_CORE_MASTERS)
 */
import TransactionTabs, { useExtraFields } from "../../components/TransactionTabs";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDoc, useDocList, useInsert, useSave } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { t } from "../../i18n/strings";
import { Card, CheckField, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import { FormActions, FormLayout } from "../../components/form";

type Doc = {
  name: string;
  cost_center_name?: string;
  company?: string;
  parent_cost_center?: string;
  is_group?: number;
  disabled?: 0 | 1;
};

export default function CostCenterForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const isNew = name === "new";
  const session = useSession();
  const company = session.company || "";

  const extra = useExtraFields();
  const existing = useDoc<Doc>(DT.costCenter, isNew ? undefined : name, isNew ? null : name, {
    isPaused: () => isNew,
  });

  const parentCcs = useDocList<{ name: string; cost_center_name?: string }>(DT.costCenter, {
    fields: ["name", "cost_center_name"],
    filters: [
      ["is_group", "=", 1],
      ...(company ? [["company", "=", company] as [string, string, string]] : []),
    ],
    limit: 200,
  });

  const create = useInsert();
  const update = useSave();

  const [form, setForm] = useState({
    cost_center_name: "",
    company,
    parent_cost_center: "",
    is_group: 0,
    disabled: 0 as 0 | 1,
  });
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    const d = existing.data;
    if (!d) return;
    setForm({
      cost_center_name: d.cost_center_name || d.name || "",
      company: d.company || company,
      parent_cost_center: d.parent_cost_center || "",
      is_group: d.is_group || 0,
      disabled: (d.disabled ? 1 : 0) as 0 | 1,
    });
  }, [existing.data, company]);

  const setField = (k: keyof typeof form, v: string | number) =>
    setForm((f) => ({ ...f, [k]: v }));
  const ready = !!form.cost_center_name.trim() && !!form.company.trim() && !!form.parent_cost_center.trim();

  async function saveFn() {
    if (!ready) return;
    setBusy(true);
    setSaveError(null);
    try {
      if (isNew) {
        const doc = (await create.createDoc(DT.costCenter, { ...extra.payload, ...form })) as { name: string };
        nav(`/cost-centers/${encodeURIComponent(doc.name)}`);
      } else {
        await update.updateDoc(DT.costCenter, name, { ...extra.payload, ...form });
        nav(`/cost-centers/${encodeURIComponent(name)}`);
      }
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const parentOptions = parentCcs.data ?? [];

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/cost-centers")}>
            {t("cc.title")}
          </button>
        }
        title={isNew ? t("cc.newTitle") : form.cost_center_name || name}
        actions={
          !isNew ? (<DocHistory doctype={DT.costCenter} name={name} />) : null
        }
      />
      {saveError && <ErrorBox error={saveError} />}
      <TransactionTabs
        doctype={DT.costCenter}
        name={isNew ? "" : name}
        doc={{ ...(existing.data as Record<string, unknown>), ...form }}
        managed={Object.keys(form)}
        extra={extra}
        busy={busy}
      >
      <FormLayout>
        <Card>
          <div className="fg">
            <CheckField
              label={t("common.disabled")}
              hint={t("doc.offHint")}
              checked={!!form.disabled}
              onChange={(on) => setForm((f) => ({ ...f, disabled: on ? 1 : 0 }))}
            />
            <Field label={t("cc.col.name")} required>
              <input
                className="ctl"
                value={form.cost_center_name}
                onChange={(e) => setField("cost_center_name", e.target.value)}
                placeholder={t("cc.namePh")}
              />
            </Field>
            <Field label={t("cc.col.company")} required>
              <input className="ctl" value={form.company} readOnly disabled />
            </Field>
            <Field label={t("cc.col.parent")} required>
              <select
                className="ctl"
                value={form.parent_cost_center}
                onChange={(e) => setField("parent_cost_center", e.target.value)}
              >
                <option value="">{t("cc.parentPh")}</option>
                {parentOptions.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.cost_center_name || p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("cc.col.isGroup")}>
              <select
                className="ctl"
                value={form.is_group}
                onChange={(e) => setField("is_group", Number(e.target.value))}
              >
                <option value={0}>{t("no")}</option>
                <option value={1}>{t("yes")}</option>
              </select>
            </Field>
          </div>
        </Card>
        <FormActions
          onSave={() => void saveFn()}
          onDiscard={() => nav(isNew ? "/cost-centers" : `/cost-centers/${encodeURIComponent(name)}`)}
          busy={busy}
          ready={ready}
        />
      </FormLayout>
      </TransactionTabs>
    </>
  );
}
