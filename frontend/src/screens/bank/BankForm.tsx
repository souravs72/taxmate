/**
 * Bank create/edit form.
 * Callers: App.tsx /banks/new, /banks/:name/edit.
 * API: taxmate.api.resource.insert/save on "Bank".
 * Schema: { bank_name, swift_number, website }
 *
 * Bank is named after bank_name, so the name field is the record's identity
 * and cannot be edited once it exists — the same rule Desk applies.
 */
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDoc, useInsert, useSave } from "../../lib/resource";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import { FormActions, FormLayout } from "../../components/form";

type Doc = {
  name: string;
  bank_name?: string;
  swift_number?: string;
  website?: string;
};

export default function BankForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const isNew = name === "new";

  const existing = useDoc<Doc>(DT.bank, isNew ? undefined : name, isNew ? null : name, { isPaused: () => isNew });
  const create = useInsert();
  const update = useSave();

  const [form, setFormState] = useState({
    bank_name: "",
    swift_number: "",
    website: "",
  });
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    const d = existing.data;
    if (!d) return;
    setFormState({
      bank_name: d.bank_name || d.name || "",
      swift_number: d.swift_number || "",
      website: d.website || "",
    });
  }, [existing.data]);

  const set = (k: string, v: string) => setFormState((f) => ({ ...f, [k]: v }));
  const ready = !!form.bank_name.trim();

  async function saveFn() {
    if (!ready) return;
    setBusy(true);
    setSaveError(null);
    try {
      if (isNew) {
        const doc = await create.createDoc(DT.bank, { ...form, doctype: DT.bank }) as { name: string };
        nav(`/banks/${encodeURIComponent(doc.name)}`);
      } else {
        /* bank_name is the record's name; sending it back would be a rename,
           which this form does not do. */
        const { bank_name: _unused, ...rest } = form;
        await update.updateDoc(DT.bank, name, rest);
        nav(`/banks/${encodeURIComponent(name)}`);
      }
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/banks")}>
            {t("bank.title")}
          </button>
        }
        title={isNew ? t("bank.newTitle") : t("bank.editTitle")}
        actions={!isNew ? <DocHistory doctype={DT.bank} name={name} /> : null}
      />
      {saveError && <ErrorBox error={saveError} />}
      <FormLayout>
        <Card>
          <div className="fg">
            <Field label={t("bank.bankName")} required hint={isNew ? undefined : t("bank.nameFixed")}>
              <input
                type="text"
                value={form.bank_name}
                onChange={(e) => set("bank_name", e.target.value)}
                placeholder={t("bank.bankNamePh")}
                disabled={!isNew}
              />
            </Field>
            <Field label={t("bank.swift")} hint={t("bank.swiftHint")}>
              <input
                type="text"
                dir="ltr"
                value={form.swift_number}
                onChange={(e) => set("swift_number", e.target.value.toUpperCase())}
                placeholder={t("bank.swiftPh")}
              />
            </Field>
            <Field label={t("bank.website")}>
              <input
                type="text"
                dir="ltr"
                value={form.website}
                onChange={(e) => set("website", e.target.value)}
                placeholder={t("bank.websitePh")}
              />
            </Field>
          </div>
        </Card>
        <FormActions
          onSave={() => void saveFn()}
          onDiscard={() => nav(isNew ? "/banks" : `/banks/${encodeURIComponent(name)}`)}
          busy={busy}
          ready={ready}
        />
      </FormLayout>
    </>
  );
}
