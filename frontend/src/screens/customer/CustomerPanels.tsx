import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import { Card, ErrorBox, Loading } from "../../components/ui";
import LinkField from "../../components/LinkField";
import { METHOD } from "../../lib/frappe";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { money, date } from "../../lib/format";
import { t, tStatus } from "../../i18n/strings";

type Metric = { value: number; count?: number; delta?: number; past_due?: number; overdue?: number };
type Summary = {
  empty?: boolean;
  company: string;
  currency: string;
  loyalty_points?: number;
  errors: Record<string, number>;
  position?: { net_sales?: Metric; net_purchases?: Metric };
  pipeline?: Record<string, Metric>;
  trend?: { points: { month: string; value: number }[]; average: number };
};
type Receivables = {
  outstanding: Metric & { unpaid_count: number; days_to_pay?: number };
  overdue: Metric;
  advances: Metric;
  credit?: { limit: number; used: number | null };
  ageing: { buckets: { label: string; value: number }[]; overdue_pct: number };
};
type Transaction = {
  name: string;
  doctype: string;
  type_label: string;
  date: string;
  status: string;
  amount: number;
  outstanding?: number;
};
const salesPaths: Record<string, string> = {
  "Sales Invoice": "/invoices",
  "Sales Order": "/orders",
  "Payment Entry": "/payments",
};
const periods = ["Current Fiscal Year", "Last 12 Months", "This Quarter", "Last Fiscal Year"];

function metric(label: string, m?: Metric) {
  if (!m) return null;
  return (
    <div key={label}>
      {label}
      {m.count != null && ` (${m.count})`}
      <br />
      <strong>{money(m.value)}</strong> {m.delta != null && ` (${m.delta}%)`}
      {!!(m.past_due || m.overdue) && (
        <span>
          {" "}
          · {t("cust.overdue")} {m.past_due || m.overdue}
        </span>
      )}
    </div>
  );
}

export function Overview({ name, children, supplier }: { name: string; children?: ReactNode; supplier?: boolean }) {
  const party_type = supplier ? "Supplier" : "Customer";
  const paths: Record<string, string> = supplier ? {
    "Purchase Invoice": "/purchase-invoices",
    "Purchase Receipt": "/purchase-receipts",
    "Purchase Order": "/purchase-orders",
    "Payment Entry": "/payments",
  } : salesPaths;
  const [period, setPeriod] = useState(periods[0]);
  const [kind, setKind] = useState("All");
  const [limit, setLimit] = useState(20);
  const summary = useFrappeGetCall<{ message: Summary }>(METHOD.customerOverview, { name, period, party_type });
  const s = summary.data?.message;
  const balances = useFrappeGetCall<{ message?: Receivables }>(
    METHOD.customerReceivables, { name, party_type }, s && !s.empty ? `${party_type}-ar-${name}` : null
  );
  const recent = useFrappeGetCall<{ message: Transaction[] }>(
    METHOD.customerTransactions, { name, kind, limit, party_type }, s && !s.empty ? JSON.stringify(["party-transactions",party_type,name,kind,limit]) : null
  );
  if (s?.empty) return (
    <Card title={t("cust.noActivity")}>
      {!supplier && <p>{t("cust.activityHint")}</p>}
      <div className="customer-empty">{children}</div>
    </Card>
  );
  const ar = balances.data?.message;
  const rows = recent.data?.message || [];
  return (
    <>
      {[summary, balances, recent].map((call, i) =>
        call.error ? <ErrorBox key={i} error={call.error} onRetry={() => void call.mutate()} /> : null
      )}
      <Card title={s ? `${s.company} · ${s.currency}` : t("cust.summary")}>
        <select
          className="ctl"
          aria-label={t("cust.period")}
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        >
          {periods.map((p) => (
            <option key={p} value={p}>
              {t("cust." + p)}
            </option>
          ))}
        </select>
        {summary.isLoading && <Loading />}
        {s && Object.keys(s.errors).length > 0 && (
          <p role="alert">
            {t("cust.partial")} {Object.keys(s.errors).join(", ")}
          </p>
        )}
        <div className="grid2">
          {supplier ? metric(t("supp.purchases"), s?.position?.net_purchases) : metric(t("cust.sales"), s?.position?.net_sales)}
          {!!s?.loyalty_points && (
            <div>
              {t("cust.points")} {s.loyalty_points}
            </div>
          )}
          {Object.entries(s?.pipeline || {}).map(([key, m]) => metric(t("cust." + key), m))}
        </div>
        {s?.trend && (
          <details>
            <summary>
              {t("cust.trend")} · {t("cust.average")} {money(s.trend.average)}
            </summary>
            <div className="customer-trend">
              {s.trend.points.map((p) => (
                <div key={p.month}>
                  <span>{date(p.month)}</span>
                  <meter
                    aria-label={date(p.month)}
                    min={Math.min(0, ...s.trend!.points.map((row) => row.value))}
                    max={Math.max(1, ...s.trend!.points.map((row) => row.value))}
                    value={p.value}
                  />
                  <span>{money(p.value)}</span>
                </div>
              ))}
            </div>
          </details>
        )}
      </Card>
      {ar && (
        <Card title={t(supplier ? "nav.payables" : "cust.ar")}>
          <div className="grid2">
            {metric(t("cust.outstanding"), { ...ar.outstanding, count: ar.outstanding.unpaid_count })}
            {metric(t("cust.overdue"), ar.overdue)}
            {metric(t("cust.advances"), ar.advances)}
            {ar.credit && <div>
              {t("cust.credit")} {ar.credit.used == null ? "—" : money(ar.credit.used)} / {money(ar.credit.limit)}
            </div>}
            {ar.outstanding.days_to_pay != null && (
              <div>
                {t("cust.days")} {ar.outstanding.days_to_pay}
              </div>
            )}
          </div>
          <details>
            <summary>
              {t("cust.ageing")} · {ar.ageing.overdue_pct}% {t("cust.overdue")}
            </summary>
            {ar.ageing.buckets.map((b) => (
              <div key={b.label}>
                {b.label} · {money(b.value)}
              </div>
            ))}
          </details>
        </Card>
      )}
      <Card title={t("cust.recent")}>
        <select
          className="ctl"
          value={kind}
          aria-label={t("cust.recent")}
          onChange={(e) => {
            setKind(e.target.value);
            setLimit(20);
          }}
        >
          {["All", ...Object.keys(paths)].map((k) => (
            <option key={k} value={k}>
              {k.startsWith("Purchase ") ? t("nav." + k.replace("Purchase ", "purchase") + "s") : t("cust." + k)}
            </option>
          ))}
        </select>
        {recent.isLoading ? <Loading /> : !recent.error && !rows.length && <p>{t("list.emptyGeneric")}</p>}
        {rows.map((r) => (
          <p key={r.doctype + r.name}>
            <Link to={paths[r.doctype] + "/" + encodeURIComponent(r.name)}>
              {r.type_label} · {r.name}
            </Link>
            {" · "}
            {date(r.date)} · {tStatus(r.status)} · {money(r.amount)}
            {r.outstanding != null && ` · ${t("cust.outstanding")} ${money(r.outstanding)}`}
          </p>
        ))}
        {rows.length === limit && limit < 100 && (
          <button className="btn ghost" onClick={() => setLimit(limit + 20)}>
            {t("cust.more")}
          </button>
        )}
      </Card>
    </>
  );
}

type Items = {
  frequent?: { item_code: string; item_name: string; order_count: number; last_ordered: string }[];
  rules?: {
    name: string;
    party?: string;
    restrict_based_on: string;
    based_on_value: string;
    item_count?: number;
  }[];
  create: boolean;
  remove: boolean;
};

export function CustomerItems({ name, supplier }: { name: string; supplier?: boolean }) {
  const party_type = supplier ? "Supplier" : "Customer";
  const writable = canWrite(useSession());
  const { data, error, isLoading, mutate } = useFrappeGetCall<{ message: Items }>(METHOD.customerItems, { name, party_type });
  const action = useFrappePostCall(METHOD.customerChangeItem);
  const [kind, setKind] = useState("Item");
  const [value, setValue] = useState("");
  const [failure, setFailure] = useState<unknown>(null);
  async function change(remove = "") {
    if (action.loading || (remove && !window.confirm(t("cust.remove")))) return;
    setFailure(null);
    try {
      await action.call({ name, party_type, kind, value, remove });
      setValue("");
      await mutate();
    } catch (err) {
      setFailure(err);
    }
  }
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => void mutate()} />;
  const info = data?.message;
  return (
    <>
      {info?.frequent && (
        <Card title={t("cust.frequent")}>
          {!info.frequent.length && <p>{t(supplier ? "list.emptyGeneric" : "cust.noOrders")}</p>}
          {info.frequent.map((item) => (
            <p key={item.item_code}>
              <Link to={`/catalogue/items/${encodeURIComponent(item.item_code)}`}>
                {item.item_name} · {item.item_code}
              </Link>
              {" · "}
              {supplier ? <span>{item.order_count} {t("nav.purchaseOrders")}</span> : <Link
                to={`/orders?linked_customer=${encodeURIComponent(name)}&ordered_item=${encodeURIComponent(
                  item.item_code
                )}`}
              >
                {item.order_count} {t("nav.salesOrders")}
              </Link>}{" "}
              · {date(item.last_ordered)}
            </p>
          ))}
        </Card>
      )}
      {info?.rules && (
        <Card title={t("cust.rules")}>
          {!!failure && <ErrorBox error={failure} />}
          {!info.rules.length && <p>{t("cust.unrestricted")}</p>}
          {info.rules.map((rule) => (
            <p key={rule.name}>
              {t("cust." + rule.restrict_based_on)} · {rule.based_on_value}
              {rule.item_count != null && ` (${rule.item_count})`} {rule.party}
              {writable && !rule.party && info.remove && (
                <button className="btn ghost" disabled={action.loading} onClick={() => void change(rule.name)}>
                  {t("common.remove")}
                </button>
              )}
            </p>
          ))}
          {writable && info.create && (
            <>
              <p>{t("cust.restrict")}</p>
              <div className="grid2">
                <select
                  className="ctl"
                  aria-label={t("cust.rules")}
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value);
                    setValue("");
                  }}
                >
                  {["Item", "Item Group", "Brand"].map((k) => (
                    <option key={k} value={k}>
                      {k.startsWith("Purchase ") ? t("nav." + k.replace("Purchase ", "purchase") + "s") : t("cust." + k)}
                    </option>
                  ))}
                </select>
                <label>
                  {t("cust." + kind)}
                  <LinkField key={kind} doctype={kind} value={value} onChange={setValue} />
                </label>
              </div>
              <button className="btn" disabled={!value || action.loading} onClick={() => void change()}>
                {t("cust.addRule")}
              </button>
            </>
          )}
        </Card>
      )}
    </>
  );
}
