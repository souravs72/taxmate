/**
 * Bank Desk Form (create, view, and edit).
 * Callers: App.tsx /banks/new, /banks/:name, /banks/:name/edit.
 * API: taxmate.api.resource.insert/save on "Bank".
 * Uses Frappe Desk layout engine (form_layout.get + DocTabShell).
 */
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDeskForm } from "../../lib/deskForm";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

export default function BankForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const session = useSession();
  const writable = canWrite(session);

  const isEditRoute = location.pathname.endsWith("/edit");
  const { isNew, existing, values, setField, save, busy, saveError } = useDeskForm(
    DT.bank,
    name,
  );
  const [isEditing, setIsEditing] = useState(isNew || isEditRoute);

  useEffect(() => {
    setIsEditing(isNew || isEditRoute);
  }, [isNew, isEditRoute]);

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const title = String(values.bank_name || values.name || name);
  const ready = !!String(values.bank_name || values.name || "").trim();

  async function onSave() {
    try {
      const doc = await save();
      setIsEditing(false);
      nav(`/banks/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError */
    }
  }

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/banks")}>
            {t("bank.title")}
          </button>
        }
        title={isNew ? t("bank.new") : title}
        actions={
          <>
            {!isNew && <DocHistory doctype={DT.bank} name={name} />}
            {isNew || isEditing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav("/banks");
                    else setIsEditing(false);
                  }}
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
            ) : writable ? (
              <button
                type="button"
                className="btn"
                onClick={() => setIsEditing(true)}
              >
                {t("form.edit")}
              </button>
            ) : null}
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
        doctype={DT.bank}
        name={isNew ? "" : name}
        doc={values}
        onChange={isNew || isEditing ? setField : undefined}
      >
        {saveError ? <ErrorBox error={saveError} /> : null}
      </DocTabShell>
    </>
  );
}
