import { RegisterBack } from "../../components/UaeDocument";
/**
 * New VAT 201 filing. Catalog get_or_create_vat_201.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import TransactionTabs, { useExtraFields } from "../../components/TransactionTabs";
import { useInsert } from "../../lib/resource";
import { DT, METHOD } from "../../lib/frappe";
import { useSession } from "../../lib/session";
import { useVatSuggestion } from "../../components/UaeWorkspace";
import { getLang } from "../../lib/i18n";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Field, PageHead } from "../../components/ui";
import { FormLayout } from "../../components/form";

export default function Vat201Form() {
  const nav = useNavigate();
  const session = useSession();
  const extra = useExtraFields();
  const draft = useInsert();
  const defaults = useVatSuggestion();
  const create = useFrappePostCall<{ message: string }>(METHOD.getOrCreateVat201);
  const [start, setPeriodStart] = useState<string>();
  const [end, setPeriodEnd] = useState<string>();
  const periodStart = start ?? (end == null ? defaults?.start : "") ?? "";
  const periodEnd = end ?? (start == null ? defaults?.end : "") ?? "";
  const invalid = !periodStart || !periodEnd || periodStart > periodEnd;
  const [busy, setBusy] = useState(false);

  async function prepare() {
    if (busy || !session.company || invalid) return;
    setBusy(true);
    try {
      const period = {
        company: session.company,
        period_start: periodStart,
        period_end: periodEnd,
      };
      // Edited drafts must pass the controller's uniqueness checks. Never overwrite
      // an existing filing when the user has typed additional values.
      const name = Object.keys(extra.payload).length
        ? String((await draft.createDoc(DT.vat201, { ...extra.payload, ...period })).name)
        : (await create.call(period)).message;
      if (name) nav(`/vat-201/${encodeURIComponent(name)}`);
    } catch {
      // Each request exposes its error below.
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead
        eyebrow={<RegisterBack to="/vat-201" label={t("nav.vat201")} />}
        title={t("v201.new")}
        actions={
          <>
            <button type="button" className="btn ghost" onClick={() => nav("/vat-201")}>{t("soc.discard")}</button>
            <button type="button" className="btn" disabled={invalid || busy || !session.company || create.loading}
              onClick={() => void prepare()}>
              {busy || create.loading ? t("soc.saving") : t("v201.prepare")}
            </button>
          </>
        }
      />
      {create.error && <ErrorBox error={create.error} />}
      {draft.error && <ErrorBox error={draft.error} />}
      <p className="uae-note">{defaults && start == null && end == null
        ? (getLang()==="ar" ? "آخر فترة مكتملة حسب إعداد الشركة. تأكد منها في إمارات تاكس." : "Latest complete period from company setup. Check the dates against EmaraTax before preparing.")
        : (getLang()==="ar" ? "أدخل تواريخ الفترة المسجلة في إمارات تاكس." : "Use the period dates shown in EmaraTax.")}</p>
      <TransactionTabs doctype={DT.vat201} name="" extra={extra} busy={busy}
        doc={{ company: session.company, period_start: periodStart, period_end: periodEnd, status: "Draft" }}
        managed={["period_start", "period_end", "status"]}>
      <FormLayout>
        <Card bodyClass="cbody uae-period">
          <Field label={t("coa.company")} htmlFor="coa-company" required>
            <input id="coa-company" className="ctl" value={session.company || ""} readOnly />
          </Field>
          <Field label={t("v201.periodStart")} htmlFor="v201-periodStart" required>
            <input id="v201-periodStart" className="ctl" type="date" value={periodStart}
              onChange={(e) => { setPeriodEnd(periodEnd); setPeriodStart(e.target.value); }} />
          </Field>
          <Field label={t("v201.periodEnd")} htmlFor="v201-periodEnd" required>
            <input id="v201-periodEnd" className="ctl" type="date" value={periodEnd}
              onChange={(e) => { setPeriodStart(periodStart); setPeriodEnd(e.target.value); }} />
          </Field>
        </Card>
      </FormLayout>
      </TransactionTabs>
    </>
  );
}
