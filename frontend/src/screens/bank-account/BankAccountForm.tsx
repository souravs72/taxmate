/**
 * Bank Account create/edit form.
 * Callers: App.tsx /bank-accounts/new, /bank-accounts/:name/edit.
 * API: taxmate.api.resource.insert/save on "Bank Account".
 * Schema: { account_name, bank, account, company, is_company_account, is_default,
 *           account_type, iban, bank_account_no, branch_code, party_type, party,
 *           wps_agent, disabled }
 *
 * iban / bank_account_no / branch_code / is_default are standard ERPNext fields;
 * wps_agent is a custom field the UAE WPS app adds. The WPS salary file reads
 * iban, bank_account_no, is_default and wps_agent straight off this record — for
 * the employer account and for each employee's own — so these are the fields a
 * payroll run fails without.
 *
 * An account that is not a company account belongs to somebody: party type and
 * party appear in its place, which is how an employee's account is recorded.
 */
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useFrappeGetCall } from "frappe-react-sdk";

import { DT, METHOD } from "../../lib/frappe";
import { useDoc, useInsert, useSave } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { t } from "../../i18n/strings";
import { Card, CheckField, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import LinkField from "../../components/LinkField";
import { FormActions, FormLayout } from "../../components/form";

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

/** The party types a bank account is realistically held by. */
const PARTY_TYPES = ["Customer", "Supplier", "Employee", "Shareholder"];

/** UAE IBANs are AE plus 21 digits. Spaces are how people paste them. */
const AE_IBAN = /^AE\d{21}$/;
const tidy = (raw: string) => raw.replace(/\s+/g, "").toUpperCase();

export default function BankAccountForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const session = useSession();
  const isNew = name === "new";

  const existing = useDoc<Doc>(DT.bankAccount, isNew ? undefined : name, isNew ? null : name, { isPaused: () => isNew });
  const create = useInsert();
  const update = useSave();

  /* The WPS Agent field only exists when the UAE WPS app is installed. */
  const flags = useFrappeGetCall<{ message: { enable_wps?: boolean } }>(
    METHOD.getFeatureFlags,
    undefined,
    "bank-account-flags",
    { revalidateOnFocus: false },
  );
  const wps = !!flags.data?.message?.enable_wps;

  const [form, setFormState] = useState({
    account_name: "",
    bank: "",
    account: "",
    company: session.company ?? "",
    is_company_account: 1 as 0 | 1,
    is_default: 0 as 0 | 1,
    account_type: "",
    iban: "",
    bank_account_no: "",
    branch_code: "",
    party_type: "",
    party: "",
    wps_agent: "",
    is_credit_card: 0 as 0 | 1,
    disabled: 0 as 0 | 1,
  });
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    const d = existing.data;
    if (!d) return;
    setFormState({
      account_name: d.account_name || d.name || "",
      bank: d.bank || "",
      account: d.account || "",
      company: d.company || session.company || "",
      is_company_account: (d.is_company_account ?? 1) as 0 | 1,
      is_default: (d.is_default || 0) as 0 | 1,
      account_type: d.account_type || "",
      iban: d.iban || "",
      bank_account_no: d.bank_account_no || "",
      branch_code: d.branch_code || "",
      party_type: d.party_type || "",
      party: d.party || "",
      wps_agent: d.wps_agent || "",
      is_credit_card: (d.is_credit_card || 0) as 0 | 1,
      disabled: (d.disabled || 0) as 0 | 1,
    });
  }, [existing.data, session.company]);

  const set = (k: string, v: string | number) => setFormState((f) => ({ ...f, [k]: v }));
  const company = !!form.is_company_account;
  const ibanOdd = !!form.iban && !AE_IBAN.test(form.iban);
  const ready = !!form.account_name && !!form.company && (company || (!!form.party_type && !!form.party));

  async function saveFn() {
    if (!ready) return;
    setBusy(true);
    setSaveError(null);
    /* A company account has no party; clear the pair rather than leave a
       stale owner on the record. */
    const payload = company ? { ...form, party_type: "", party: "" } : form;
    try {
      if (isNew) {
        const doc = await create.createDoc(DT.bankAccount, { ...payload, doctype: DT.bankAccount }) as { name: string };
        nav(`/bank-accounts/${encodeURIComponent(doc.name)}`);
      } else {
        await update.updateDoc(DT.bankAccount, name, payload);
        nav(`/bank-accounts/${encodeURIComponent(name)}`);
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
          <button type="button" className="btn quiet" onClick={() => nav("/bank-accounts")}>
            {t("ba.title")}
          </button>
        }
        title={isNew ? t("ba.newTitle") : t("ba.editTitle")}
        actions={
          !isNew ? (<DocHistory doctype={DT.bankAccount} name={name} />) : null
        }
      />
      {saveError && <ErrorBox error={saveError} />}
      <FormLayout>
        <Card>
          <div className="fg">
            <Field label={t("ba.accountName")} required>
              <input
                type="text"
                value={form.account_name}
                onChange={(e) => set("account_name", e.target.value)}
                placeholder={t("ba.accountNamePh")}
              />
            </Field>
            <Field label={t("ba.bank")}>
              <LinkField
                doctype="Bank"
                value={form.bank}
                onChange={(v) => set("bank", v)}
                placeholder={t("ba.bankPh")}
              />
            </Field>
            <Field label={t("ba.account")}>
              <LinkField
                doctype="Account"
                value={form.account}
                onChange={(v) => set("account", v)}
                placeholder={t("ba.accountPh")}
                filters={
                  form.company
                    ? { company: form.company, account_type: "Bank", is_group: 0 }
                    : { account_type: "Bank", is_group: 0 }
                }
              />
            </Field>
            <Field label={t("ba.col.company")} required>
              <LinkField
                doctype="Company"
                value={form.company}
                onChange={(v) => set("company", v)}
                placeholder={t("ba.companyPh")}
              />
            </Field>
            <Field label={t("ba.col.accountType")}>
              <input
                type="text"
                value={form.account_type}
                onChange={(e) => set("account_type", e.target.value)}
                placeholder={t("ba.accountTypePh")}
              />
            </Field>
          </div>
        </Card>

        <Card title={t("ba.bankDetails")}>
          <div className="fg">
            <Field label={t("ba.iban")} hint={ibanOdd ? t("ba.ibanOdd") : t("ba.ibanHint")}>
              <input
                type="text"
                dir="ltr"
                inputMode="text"
                autoComplete="off"
                value={form.iban}
                onChange={(e) => set("iban", tidy(e.target.value))}
                placeholder={t("ba.ibanPh")}
              />
            </Field>
            <Field label={t("ba.accountNo")}>
              <input
                type="text"
                dir="ltr"
                autoComplete="off"
                value={form.bank_account_no}
                onChange={(e) => set("bank_account_no", e.target.value.trim())}
                placeholder={t("ba.accountNoPh")}
              />
            </Field>
            <Field label={t("ba.branchCode")} hint={t("ba.branchCodeHint")}>
              <input
                type="text"
                dir="ltr"
                autoComplete="off"
                value={form.branch_code}
                onChange={(e) => set("branch_code", e.target.value.trim())}
                placeholder={t("ba.branchCodePh")}
              />
            </Field>
            {wps ? (
              <Field label={t("ba.wpsAgent")} hint={t("ba.wpsAgentHint")}>
                <LinkField
                  doctype="WPS Agent"
                  value={form.wps_agent}
                  onChange={(v) => set("wps_agent", v)}
                  placeholder={t("ba.wpsAgentPh")}
                  filters={{ is_active: 1 }}
                />
              </Field>
            ) : null}
          </div>
        </Card>

        <Card title={t("ba.ownership")}>
          <div className="fg">
            <CheckField
              label={t("ba.isCompanyAccount")}
              hint={t("ba.isCompanyAccountHint")}
              checked={company}
              onChange={(on) => set("is_company_account", on ? 1 : 0)}
            />
            {!company ? (
              <>
                <Field label={t("ba.partyType")} required>
                  <select
                    className="ctl"
                    value={form.party_type}
                    onChange={(e) => {
                      set("party_type", e.target.value);
                      set("party", "");
                    }}
                  >
                    <option value="">{t("ba.partyTypePh")}</option>
                    {PARTY_TYPES.map((pt) => (
                      <option key={pt} value={pt}>{t(`ba.party.${pt}`)}</option>
                    ))}
                  </select>
                </Field>
                <Field label={t("ba.party")} required>
                  <LinkField
                    doctype={form.party_type}
                    value={form.party}
                    onChange={(v) => set("party", v)}
                    placeholder={t("ba.partyPh")}
                    disabled={!form.party_type}
                  />
                </Field>
              </>
            ) : null}
            <CheckField
              label={t("ba.isDefault")}
              hint={t("ba.isDefaultHint")}
              checked={!!form.is_default}
              onChange={(on) => set("is_default", on ? 1 : 0)}
            />
            <CheckField
              label={t("ba.isCreditCard")}
              hint={t("ba.isCreditCardHint")}
              checked={!!form.is_credit_card}
              onChange={(on) => set("is_credit_card", on ? 1 : 0)}
            />
            {!isNew && (
              <CheckField
                label={t("ba.disabledLabel")}
                checked={!!form.disabled}
                onChange={(on) => set("disabled", on ? 1 : 0)}
              />
            )}
          </div>
        </Card>

        <FormActions
          onSave={() => void saveFn()}
          onDiscard={() => nav(isNew ? "/bank-accounts" : `/bank-accounts/${encodeURIComponent(name)}`)}
          busy={busy}
          ready={ready}
        />
      </FormLayout>
    </>
  );
}
