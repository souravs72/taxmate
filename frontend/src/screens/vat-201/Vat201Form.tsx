import { validPeriod } from "../compliance/registerRules";
/**
 * New VAT 201 filing. Catalog get_or_create_vat_201.
 */
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";

import TransactionTabs, { useExtraFields } from "../../components/TransactionTabs";
import { useInsert } from "../../lib/resource";
import { DT, METHOD } from "../../lib/frappe";
import { useSession } from "../../lib/session";
import { useListViewSpec } from "../../lib/listMeta";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import { FormLayout } from "../../components/form";

type Period = { start: string; end: string };
type Schedule = { company: string; vat_period?: Period };

export default function Vat201Form() {
  const { company, user, today } = useSession();
  const { spec, error, mutate } = useListViewSpec(DT.vat201);
  const query = useFrappeGetCall<{ message: Schedule }>(
    "taxmate.uae.readiness.get_uae_readiness_checklist",
    { company, include_vat_period: true },
    company ? JSON.stringify(["vat-schedule", user, company, today]) : null,
  );
  if (query.error) return <ErrorBox error={query.error} onRetry={() => query.mutate()} />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!spec) return <Loading />;
  if (!company || !spec.permissions?.create) return <PageHead title={t("filing.unavailable")} />;
  if (query.data?.message.company !== company) return <Loading />;
  return <PeriodForm key={company} defaults={query.data.message.vat_period} />;
}

function PeriodForm({ defaults }: { defaults?: Period }) {
  const nav = useNavigate();
  const session = useSession();
  const extra = useExtraFields();
  const draft = useInsert();
  const saving = useRef(false);
  const create = useFrappePostCall<{ message: string }>(METHOD.getOrCreateVat201);
  const [periodStart, setPeriodStart] = useState(defaults?.start ?? "");
  const [periodEnd, setPeriodEnd] = useState(defaults?.end ?? "");
  const [busy, setBusy] = useState(false);

  async function prepare() {
    if (saving.current || !session.company || !validPeriod(periodStart, periodEnd)) return;
    saving.current = true;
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
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/vat-201")}>
            {t("nav.vat201")}
          </button>
        }
        title={t("v201.new")}
        actions={
          <>
            <button type="button" className="btn ghost" onClick={() => nav("/vat-201")}>{t("soc.discard")}</button>
            <button type="button" className="btn" disabled={busy || !session.company || create.loading || !validPeriod(periodStart, periodEnd)}
              onClick={() => void prepare()}>
              {busy || create.loading ? t("soc.saving") : t("v201.prepare")}
            </button>
          </>
        }
      />
      {create.error && <ErrorBox error={create.error} />}
      {draft.error && <ErrorBox error={draft.error} />}
      {periodEnd && periodStart > periodEnd && <p role="alert">{t("filing.dateOrder")}</p>}
      <TransactionTabs doctype={DT.vat201} name="" extra={extra} busy={busy}
        doc={{ company: session.company, period_start: periodStart, period_end: periodEnd, status: "Draft" }}
        managed={["company", "period_start", "period_end", "status"]}>
      <FormLayout>
        <Card title={session.company}>
          <p className="filing-instruction">{t(defaults ? "filing.schedule" : "filing.manual")}</p>
          <div className="filing-period">
          <Field htmlFor="vatStart" label={t("v201.periodStart")} required>
            <input id="vatStart" className="ctl" type="date" required disabled={busy} value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)} />
          </Field>
          <Field htmlFor="vatEnd" label={t("v201.periodEnd")} required>
            <input id="vatEnd" className="ctl" type="date" required disabled={busy} value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)} />
          </Field>
          </div>
        </Card>
      </FormLayout>
      </TransactionTabs>
    </>
  );
}
