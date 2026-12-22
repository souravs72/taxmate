import { useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import { Card, ErrorBox, Loading } from "../../components/ui";
import { t } from "../../i18n/strings";

const categories = ["sales", "purchases", "stock"] as const;
type Limits = { revision: string; limits: Record<(typeof categories)[number], string> };

export default function ManagerLimits({ company, currency }: { company: string; currency: string }) {
  const query = useFrappeGetCall<{ message: Limits }>("taxmate.api.delegation.get_limits", { company },
    "manager-limits-" + company, { revalidateOnFocus: false });
  const save = useFrappePostCall<{ message: Limits }>("taxmate.api.delegation.set_limits");
  const [draft, edit] = useState<Limits>();
  const current = draft ?? query.data?.message;
  if (query.error) return <ErrorBox error={query.error} onRetry={() => query.mutate()} />;
  if (!current) return <Loading />;
  return <Card title={t("limits.title") + " · " + currency}>
    <p className="muted" style={{ marginTop: 0 }}>{t("limits.hint")}</p>
    <form onSubmit={async e => {
      e.preventDefault();
      if (!draft || save.loading) return;
      try {
        const result = await save.call({ company, revision: draft.revision, ...draft.limits });
        await query.mutate(result, false);
        edit(undefined);
      } catch { /* Keep the owner’s draft on network or validation errors. */ }
    }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,160px),1fr))", gap: 16 }}>
        {categories.map(key => <label key={key} style={{ display:"grid", gap:6,minWidth:0 }}>
          {t(`limits.${key}`)}
          <input className="ctl" type="number" required min="0" step="0.01" disabled={save.loading}
            style={{ minHeight:44, minWidth:0, width:"100%", boxSizing:"border-box" }}
            value={current.limits[key]} onChange={e => edit({ ...current, limits: { ...current.limits, [key]: e.target.value } })} />
        </label>)}
      </div>
      <button type="submit" className="btn" disabled={!draft || save.loading} style={{ minHeight:44, marginTop:12 }}>{t("limits.save")}</button>
      {draft && <button type="button" className="btn secondary" disabled={save.loading}
        style={{ minHeight: 44, marginInlineStart: 8, marginTop: 12 }}
        onClick={() => { edit(undefined); save.reset(); void query.mutate(); }}>{t("common.cancel")}</button>}
      {save.error && <ErrorBox error={save.error} />}
      {save.result && !draft && !save.error && <span role="status"> {t("limits.saved")}</span>}
    </form>
  </Card>;
}
