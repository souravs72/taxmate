/**
 * Bank detail — read-only view with Edit action for writers.
 * Callers: App.tsx /banks/:name.
 * API: taxmate.api.resource.get on "Bank".
 * Schema: { name, bank_name, swift_number, website }
 *
 * The Details body is the Desk layout, same as every other master: the shell
 * reads the DocType meta, so a field added to Bank on the site shows here
 * without a change to this screen.
 */
import { useNavigate, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDoc, useDocList } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

type Doc = {
  name: string;
  bank_name?: string;
  swift_number?: string;
  website?: string;
};

export default function BankDetail() {
  const { name = "" } = useParams();
  const nav = useNavigate();
  const session = useSession();
  const { data, error, isLoading, mutate } = useDoc<Doc>(DT.bank, name);
  const writable = canWrite(session);

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/banks")}>
            {t("bank.title")}
          </button>
        }
        title={data.bank_name || data.name}
        actions={
          <>
            <DocHistory doctype={DT.bank} name={name} />
            {writable ? (
              <button
                type="button"
                className="btn ghost"
                onClick={() => nav(`/banks/${encodeURIComponent(name)}/edit`)}
              >
                {t("inv.edit")}
              </button>
            ) : null}
          </>
        }
      >
        <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
          <span className="ordno">{data.name}</span>
          {/* A SWIFT code is Latin and fixed-width; keep it out of the RTL flow. */}
          {data.swift_number ? (
            <Pill cls="p-flat"><span dir="ltr">{data.swift_number}</span></Pill>
          ) : null}
        </p>
      </PageHead>

      <DocTabShell
        doctype={DT.bank}
        name={name}
        doc={data as unknown as Record<string, unknown>}
        after={<BankAccountsSection bank={name} />}
      />
    </>
  );
}

function BankAccountsSection({ bank }: { bank: string }) {
  const nav = useNavigate();
  const { data, isLoading } = useDocList<{
    name: string;
    account_name: string;
    company: string;
    iban?: string;
    is_company_account?: number;
    is_default?: number;
  }>(DT.bankAccount, {
    fields: ["name", "account_name", "company", "iban", "is_company_account", "is_default"],
    filters: [["bank", "=", bank]],
    limit: 50,
  });

  if (isLoading || !data || data.length === 0) return null;

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <h3 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t("ba.title")}</h3>
        <button
          type="button"
          className="btn quiet"
          onClick={() => nav("/bank-accounts/new")}
        >
          + {t("ba.new")}
        </button>
      </div>
      <div style={{ display: "grid", gap: 10 }}>
        {data.map((acc) => (
          <div
            key={acc.name}
            onClick={() => nav(`/bank-accounts/${encodeURIComponent(acc.name)}`)}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "12px 16px",
              background: "var(--card-bg, #fff)",
              border: "1px solid var(--border-color, #e5e7eb)",
              borderRadius: 8,
              cursor: "pointer",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{acc.account_name || acc.name}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted, #6b7280)", marginTop: 2 }}>
                {acc.company} {acc.iban ? ` • ${acc.iban}` : ""}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {acc.is_default ? <Pill cls="p-done">{t("ba.isDefault")}</Pill> : null}
              {acc.is_company_account ? <Pill cls="p-flat">{t("ba.companyAccount")}</Pill> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
