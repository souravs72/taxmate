/**
 * Bank Account Desk Form (create, view, and edit).
 * Callers: App.tsx /bank-accounts/new, /bank-accounts/:name, /bank-accounts/:name/edit.
 * API: taxmate.api.resource.insert/save on "Bank Account".
 * Uses Frappe Desk layout engine (form_layout.get + DocTabShell).
 */
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDeskForm } from "../../lib/deskForm";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

export default function BankAccountForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const session = useSession();
  const writable = canWrite(session);

  const isEditRoute = location.pathname.endsWith("/edit");
  const { isNew, existing, values, setField, seed, save, busy, saveError } = useDeskForm(
    DT.bankAccount,
    name,
  );
  const [isEditing, setIsEditing] = useState(isNew || isEditRoute);

  useEffect(() => {
    setIsEditing(isNew || isEditRoute);
  }, [isNew, isEditRoute]);

  useEffect(() => {
    if (!isNew) return;
    seed({
      company: session.company || "",
      ...(location.state?.customer
        ? { is_company_account: 0, party_type: "Customer", party: location.state.customer }
        : { is_company_account: 1 }),
    });
  }, [isNew, seed, session.company, location.state]);

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const title = String(values.account_name || values.name || name);
  const ready = !!String(values.account_name || "").trim();

  async function onSave() {
    try {
      const doc = await save();
      setIsEditing(false);
      nav(`/bank-accounts/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError */
    }
  }

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/bank-accounts")}>
            {t("nav.bankAccounts")}
          </button>
        }
        title={isNew ? t("ba.newTitle") : title}
        actions={
          <>
            {!isNew && <DocHistory doctype={DT.bankAccount} name={name} />}
            {isNew || isEditing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav("/bank-accounts");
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
          <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
            <span className="ordno">{name}</span>
            {values.bank ? <Pill cls="p-flat">{String(values.bank)}</Pill> : null}
            {values.company ? <Pill cls="p-flat">{String(values.company)}</Pill> : null}
            {values.iban ? <Pill cls="p-flat"><span dir="ltr">{String(values.iban)}</span></Pill> : null}
            {values.is_default ? <Pill cls="p-done">{t("ba.isDefault")}</Pill> : null}
            {values.disabled ? <Pill cls="p-cxl">{t("common.disabled") || "Disabled"}</Pill> : null}
          </p>
        )}
      </PageHead>

      <DocTabShell
        doctype={DT.bankAccount}
        name={isNew ? "" : name}
        doc={values}
        onChange={isNew || isEditing ? setField : undefined}
      >
        {saveError ? <ErrorBox error={saveError} /> : null}
      </DocTabShell>
    </>
  );
}
