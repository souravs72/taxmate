import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useDeskForm } from "../../lib/deskForm";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

interface MasterDetailProps {
  doctype: string;
  routeBase: string;
  title: string;
}

export default function MasterDetail({ doctype, routeBase, title }: MasterDetailProps) {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const { isNew, existing, values, setField, save, busy, saveError } = useDeskForm(doctype, name);
  const [isEditing, setIsEditing] = useState(isNew);

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const displayTitle = (values.employee_name || values.title || values.department_name || values.designation_name || values.branch || values.salary_component || values.name || name) as string;

  async function onSave() {
    try {
      const doc = await save();
      setIsEditing(false);
      nav(`${routeBase}/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError displayed via ErrorBox */
    }
  }

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav(routeBase)}>
            {title}
          </button>
        }
        title={isNew ? `${t("list.new")} ${title}` : displayTitle}
        actions={
          <>
            {!isNew && <DocHistory doctype={doctype} name={name} />}
            {isNew || isEditing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav(routeBase);
                    else setIsEditing(false);
                  }}
                >
                  {t("soc.discard")}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => void onSave()}
                >
                  {busy ? t("soc.saving") : t("form.save")}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={() => setIsEditing(true)}
              >
                {t("form.edit")}
              </button>
            )}
          </>
        }
      >
        {!isNew && (
          <p className="sub" style={{ marginTop: 7 }}>
            <span className="ordno">{name}</span>
          </p>
        )}
      </PageHead>

      <DocTabShell
        doctype={doctype}
        name={isNew ? "" : name}
        doc={values}
        onChange={isNew || isEditing ? setField : undefined}
      >
        {saveError ? <ErrorBox error={saveError} /> : null}
      </DocTabShell>
    </>
  );
}
