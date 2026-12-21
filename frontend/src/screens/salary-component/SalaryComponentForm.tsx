/**
 * Salary Component create/edit form.
 * Callers: App.tsx /salary-components/new, /salary-components/:name, /salary-components/:name/edit.
 * API: taxmate.api.resource.insert/save on "Salary Component".
 * Desk layout via form_layout.get renders Overview, Condition & Formula, Flexible Benefits, Accounts child table.
 */
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { DT } from "../../lib/frappe";
import { useDeskForm } from "../../lib/deskForm";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead } from "../../components/ui";
import DocTabShell from "../../components/DocTabShell";
import DocHistory from "../../components/DocHistory";

export default function SalaryComponentForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const { isNew, existing, values, setField, seed, save, busy, saveError } = useDeskForm(DT.salaryComponent, name);

  useEffect(() => {
    if (isNew) seed({ type: "Earning" });
  }, [isNew, seed]);

  const title = String(values.salary_component || values.name || name);
  const ready = !!String(values.salary_component || values.name || "").trim();

  async function onSave() {
    try {
      const doc = await save();
      nav(`/salary-components/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError displayed via ErrorBox */
    }
  }

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/salary-components")}>
            {t("salcomp.title")}
          </button>
        }
        title={isNew ? t("salcomp.new") : title}
        actions={
          <>
            {!isNew && <DocHistory doctype={DT.salaryComponent} name={name} />}
            <button
              type="button"
              className="btn ghost"
              onClick={() => nav(isNew ? "/salary-components" : `/salary-components/${encodeURIComponent(name)}`)}
            >
              {t("soc.discard")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy || !ready}
              onClick={() => void onSave()}
            >
              {busy ? t("soc.saving") : t("form.save")}
            </button>
          </>
        }
      >
        {!isNew && (
          <p className="sub" style={{ marginTop: 7 }}>
            <span className="ordno">{name}</span>
            {values.type ? <span className="p-pill p-flat" style={{ marginInlineStart: 8 }}>{String(values.type)}</span> : null}
          </p>
        )}
      </PageHead>

      <DocTabShell doctype={DT.salaryComponent} name={isNew ? "" : name} doc={values} onChange={setField}>
        {saveError ? <ErrorBox error={saveError} /> : null}
      </DocTabShell>
    </>
  );
}
