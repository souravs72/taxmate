import { useState } from "react";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import { Card, ErrorBox, Loading } from "../../components/ui";
import { METHOD } from "../../lib/frappe";
import { t } from "../../i18n/strings";

type AssignmentData = {
  current: string;
  confirmed: boolean;
  modified: string;
  choices: { name: string; full_name: string }[];
};

export default function Assignment({ company, reload }: { company: string; reload?: () => Promise<unknown> }) {
  const query = useFrappeGetCall<{ message: AssignmentData }>(
    METHOD.getAssignment, { company }, `ca-assignment-${company}`, { revalidateOnFocus: false },
  );
  const update = useFrappePostCall(METHOD.assignAccountant);
  const [accountant, choose] = useState("");
  const [reason, explain] = useState("");
  const [saved, setSaved] = useState(false);
  const data = query.data?.message;
  if (query.error) return <ErrorBox error={query.error} onRetry={() => query.mutate()} />;
  if (!data) return <Loading />;
  const ready = accountant && (!data.confirmed || accountant !== data.current) && reason.trim() && !update.loading;

  async function submit() {
    if (!data || !ready || !window.confirm(t("ca.confirm").replace("{company}", company))) return;
    setSaved(false);
    try {
      await update.call({ company, accountant, previous: data.current, modified: data.modified, reason });
      choose("");
      explain("");
      setSaved(true);
      await Promise.all([query.mutate(), reload?.()]);
    } catch {
      // The SDK exposes the server error below. Refresh before retrying a stale transfer.
      await query.mutate();
      choose("");
    }
  }

  return <Card title={t("ca.title")}>
    <p style={{ overflowWrap: "anywhere" }}>{t("ca.current")} · <strong>{data.current || "—"}</strong></p>
    {!!data.current && !data.confirmed && <p className="muted">{t("ca.unconfirmed")}</p>}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: 16 }}>
      <label style={{ display: "grid", minWidth: 0, gap: 6 }}>{t("ca.select")}
        <select className="ctl" style={{ minHeight: 44, minWidth: 0, width: "100%", boxSizing: "border-box" }} value={accountant} disabled={update.loading}
          onChange={e => { choose(e.target.value); setSaved(false); }}>
          <option value="">—</option>
          {data.choices.map(u => <option key={u.name} value={u.name}>{u.full_name} · {u.name}</option>)}
        </select>
      </label>
      <label style={{ display: "grid", minWidth: 0, gap: 6 }}>{t("ca.reason")}
        <input className="ctl" style={{ minHeight: 44, minWidth: 0, width: "100%", boxSizing: "border-box" }} maxLength={500} value={reason} disabled={update.loading}
          onChange={e => explain(e.target.value)} />
      </label>
    </div>
    <button type="button" className="btn" style={{ minHeight: 44, marginTop: 12 }} disabled={!ready}
      onClick={() => void submit()}>{t("ca.apply")}</button>
    {update.error && <ErrorBox error={update.error} />}
    {saved && <p role="status">{t("ca.success")}</p>}
  </Card>;
}
