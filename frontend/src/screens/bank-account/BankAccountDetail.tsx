/**
 * Bank Account detail — read-only view with Edit action for writers.
 * Callers: App.tsx /bank-accounts/:name.
 * API: taxmate.api.resource.get on "Bank Account".
 * Schema: { name, account_name, bank, account, company, is_company_account, account_type, disabled }
 */
import { useNavigate, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDoc } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

type Doc = {
  name: string;
  account_name?: string;
  bank?: string;
  account?: string;
  company?: string;
  is_company_account?: number;
  is_default?: number;
  account_type?: string;
  iban?: string;
  bank_account_no?: string;
  branch_code?: string;
  party_type?: string;
  party?: string;
  wps_agent?: string;
  is_credit_card?: number;
  disabled?: number;
};

export default function BankAccountDetail() {
  const { name = "" } = useParams();
  const nav = useNavigate();
  const session = useSession();
  const { data, error, isLoading, mutate } = useDoc<Doc>(DT.bankAccount, name);
  const writable = canWrite(session);

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/bank-accounts")}>
            {t("ba.title")}
          </button>
        }
        title={data.account_name || data.name}
        actions={
          <>
            <DocHistory doctype={DT.bankAccount} name={name} />
            {writable ? (
            <button type="button" className="btn ghost"
              onClick={() => nav(`/bank-accounts/${encodeURIComponent(name)}/edit`)}>
              {t("inv.edit")}
            </button>
          ) : null}
          </>}
      >
        <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
          <span className="ordno">{data.name}</span>
          {data.disabled
            ? <Pill cls="p-cxl">{t("ba.disabled")}</Pill>
            : <Pill cls="p-done">{t("ba.active")}</Pill>}
          {data.is_default ? <Pill cls="p-done">{t("ba.isDefault")}</Pill> : null}
          {data.is_credit_card ? <Pill cls="p-flat">{t("ba.isCreditCard")}</Pill> : null}
          {data.is_company_account ? (
            <Pill cls="p-flat">{t("ba.companyAccount")}</Pill>
          ) : data.party ? (
            <Pill cls="p-flat">{data.party_type || t("ba.party")}: {data.party}</Pill>
          ) : null}
          {data.bank ? <Pill cls="p-flat">{data.bank}</Pill> : null}
          {data.iban ? <Pill cls="p-flat"><span dir="ltr">{data.iban}</span></Pill> : null}
          {data.wps_agent ? (
            <Pill cls="p-flat">{t("ba.wpsAgent")}: {data.wps_agent}</Pill>
          ) : null}
        </p>
      </PageHead>

      <DocTabShell doctype={DT.bankAccount} name={name} doc={data as unknown as Record<string, unknown>}>
      </DocTabShell>
    </>
  );
}
