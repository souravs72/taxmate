import DashboardLoading from "./DashboardLoading";
/**
 * Owner dashboard for the active company.
 *
 * One server call (taxmate.api.owner_dashboard.get_owner_dashboard) carries
 * every figure. This screen only presents: the three views (Growth / Report /
 * Margin) are different readings of the same payload, so switching view never
 * refetches. Period and cost center do refetch, and live in the URL so a
 * filtered dashboard is a link.
 *
 * A section the user's role cannot read arrives as null and says so — it is
 * never drawn as zero, because a zero on a dashboard reads as a real figure.
 */

import { useIsPhone } from "../../lib/useMedia";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useFrappeGetCall } from "frappe-react-sdk";

import { METHOD } from "../../lib/frappe";
import { useSession } from "../../lib/session";
import { date, money } from "../../lib/format";
import { getLocale } from "../../lib/i18n";
import { t } from "../../i18n/strings";
import { Card, Empty, ErrorBox, PageHead, Pill } from "../../components/ui";
import { SplitBar, whole } from "../../components/charts";
import AccountantDashboard from "./AccountantDashboard";
import ClientsDashboard from "./ClientsDashboard";
import { DashSwitch, useDashMode } from "./DashSwitch";
import "./dashboard.css";
import "./financial.css";
import Performance from "./Performance";
import { margin, orderedAccounts } from "./financial";
import { canWrite } from "../../lib/roles";

/* ── Payload ─────────────────────────────────────────────────────────── */

type Flow = { value: number; count: number; prev: number; prev_count: number; by_month: number[] };
type Ageing = { total: number; overdue: number; buckets: number[] };
type Filing = {
  filed?: boolean;
  currency?: string | null;
  name: string; kind?: "vat" | "ct"; period_start?: string | null; period_end?: string | null;
  due_date: string; days: number | null; status?: string; amount: number;
};
type Payload = {
  company: string;
  currency: string;
  today: string;
  period: { key: Period; start: string; end: string; prev_start: string; prev_end: string };
  months: string[];
  cost_center: string | null;
  cost_centers: { name: string; label: string }[];
  pnl: null | {
    revenue: number; expenses: number; cogs: number;
    prev: { revenue: number; expenses: number; cogs: number };
    revenue_by_month: number[]; expenses_by_month: number[];
  };
  flows: { invoiced: Flow | null; bills: Flow | null; received: Flow | null; paid: Flow | null };
  bank: null | { total: number; accounts: { name: string; label: string; balance: number }[]; company_wide: boolean };
  vat: null | (Filing & { company_wide: boolean });
  ageing: { receivable: Ageing | null; payable: Ageing | null };
  budget: null | { rows: { account: string; label: string; budget: number; actual: number }[]; total_budget: number; total_actual: number };
  top_customers: { name: string; label: string; value: number }[];
  top_expenses: { account: string; label: string; value: number }[];
  overdue_invoices: { name: string; party: string; amount: number; currency?: string; due_date: string; days: number }[];
  bills_due: { name: string; party: string; amount: number; currency?: string; due_date: string; days: number }[];
  deadlines: Filing[];
  readiness: null | { done: number; total: number; missing: string[] };
};

type Period = "month" | "quarter" | "year";
type View = "growth" | "report" | "margin";
const PERIODS: Period[] = ["month", "quarter", "year"];
const VIEWS: View[] = ["growth", "report", "margin"];

/* ── Colours (tokens; see dashboard.css) ─────────────────────────────── */

const C = {
  rev: "var(--fin-revenue)",
  exp: "var(--fin-expense)",
  profit: "var(--fin-line)",
  cashIn: "var(--fin-income)",
  opex: "var(--fin-expense)",
  age: ["var(--od-age-0)", "var(--od-age-1)", "var(--od-age-2)", "var(--od-age-3)", "var(--od-age-4)"],
};

/* ── Small helpers ───────────────────────────────────────────────────── */

const fill = (s: string, vars: Record<string, string | number>) =>
  Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s);

function change(cur: number, prev: number): number | null {
  if (!prev) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

function pctText(n: number): string {
  return `${(Math.round(n * 10) / 10).toFixed(1)}%`;
}

function deltaText(d: number | null): string {
  if (d == null) return "—";
  return `${d >= 0 ? "↑" : "↓"} ${pctText(Math.abs(d))}`;
}

function periodLabel(p: Payload["period"]): string {
  const start = new Date(`${p.start}T00:00:00`);
  const loc = getLocale();
  const to = fill(t("od.toDate"), { d: new Date(`${p.end}T00:00:00`).toLocaleDateString(loc, { day: "numeric", month: "short" }) });
  if (p.key === "month") return `${start.toLocaleDateString(loc, { month: "long", year: "numeric" })} · ${to}`;
  if (p.key === "quarter") return `Q${Math.floor(start.getMonth() / 3) + 1} ${start.getFullYear()} · ${to}`;
  return `${date(p.start)} – ${date(p.end)}`;
}

function filingPill(days: number | null): string {
  if (days == null) return "p-flat";
  if (days < 0) return "p-overdue";
  if (days <= 14) return "p-warn";
  return "p-open";
}

function daysText(days: number | null): string {
  if (days == null) return "—";
  if (days < 0) return t("dash.daysOverdue").replace("{n}", String(-days));
  if (days === 0) return t("dash.dueToday");
  if (days === 1) return t("od.dueTomorrow");
  return t("dash.dueIn").replace("{n}", String(days));
}

/** One line the owner can act on. Uses only figures already on the payload. */
function ownerFinding(d: Payload, cur: string): string | null {
  const vat = d.vat;
  if (vat && !vat.filed && vat.status !== "Filed" && vat.days != null && vat.days <= 14) {
    if (vat.days < 0) return t("od.vat") + " · " + daysText(vat.days);
    if (vat.days === 0) return t("od.vat") + " · " + t("dash.dueToday");
    return fill(t("od.exec.vat"), { n: vat.days });
  }
  const overdue = d.ageing.receivable?.overdue ?? 0;
  if (overdue > 0) return `${cur} ${whole(overdue)} · ${t("od.overdue")}`;
  if (d.bills_due.length > 0) return t("od.billsDue");
  return null;
}

/* ── Screen ──────────────────────────────────────────────────────────── */

/** Home screen: the owner, the accountant, or the all-clients view (see DashSwitch). */
export default function Dashboard() {
  const mode = useDashMode();
  if (!mode) return <div className="odash"><DashboardLoading /></div>;
  if (mode === "clients") return <ClientsDashboard />;
  return mode === "accountant" ? <AccountantDashboard /> : <OwnerDashboard />;
}

function OwnerDashboard() {
  const nav = useNavigate();
  const session = useSession();
  const [params, setParams] = useSearchParams();

  const phone = useIsPhone();
  const [expanded, setExpanded] = useState(false);
  const period = (PERIODS.includes(params.get("period") as Period) ? params.get("period") : "month") as Period;
  const view = (VIEWS.includes(params.get("view") as View) ? params.get("view") : "growth") as View;
  const costCenter = params.get("cc") ?? "";

  const setParam = (key: string, value: string, fallback: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === fallback) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const res = useFrappeGetCall<{ message: Payload }>(
    METHOD.ownerDashboard,
    { period, cost_center: costCenter || undefined },
    session.user ? JSON.stringify(["owner-dashboard", session.user, session.company, period, costCenter]) : null,
  );
  const d = res.data?.message;
  const cur = d?.currency || session.currency || "";
  const headTitle = d?.company || session.company || t("nav.dashboard");
  const headSub = d
    ? (ownerFinding(d, cur) || periodLabel(d.period))
    : "\u00a0";

  return (
    <div className="odash odash-owner">
      <PageHead
        title={headTitle}
        sub={headSub}
        /* The role switch changes what you are looking at, not what you are
           doing: on a phone it stays under the title instead of taking a whole
           row of the action bar. Unchanged on a desktop. */
        viewControls={<DashSwitch />}
        actions={canWrite(session) &&
          <>
            <span className="dash-acts-sec">
              <button type="button" className="btn ghost" onClick={() => nav("/payments/new")}>{t("hub.receive")}</button>
              <button type="button" className="btn ghost" onClick={() => nav("/purchase-invoices/new")}>{t("od.newBill")}</button>
            </span>
            <span className="dash-acts-pri">
              <button type="button" className="btn" onClick={() => nav("/invoices/new")}>{t("hub.newSale")}</button>
            </span>
          </>
        }
      />

      {phone && <button type="button" className="fin-toggle" aria-expanded={expanded} aria-controls="dashboard-filters"
        onClick={()=>setExpanded(!expanded)}>
        <span>{d ? periodLabel(d.period) : t("od.p."+period)} · {t("od.v."+view)}
          {costCenter && <small>{costCenter}</small>}
        </span>
        <b>{t("fin.filters")} {expanded ? "−" : "+"}</b>
      </button>}
      <div className="card od-filters" id="dashboard-filters" hidden={phone && !expanded}>
        <div className="od-fgroup">
          <span className="od-flabel">{t("od.period")}</span>
          <div className="seg" role="group" aria-label={t("od.period")}>
            {PERIODS.map((p) => (
              <button key={p} type="button" aria-pressed={period === p} onClick={() => setParam("period", p, "month")}>
                {t(`od.p.${p}`)}
              </button>
            ))}
          </div>
          {d && <span className="od-plabel">{periodLabel(d.period)}</span>}
        </div>
        {(d?.cost_centers.length ?? 0) > 0 && (
          <div className="od-fgroup">
            <label className="od-flabel" htmlFor="od-cc">{t("od.costCenter")}</label>
            <select id="od-cc" className="ctl" value={costCenter} onChange={(e) => setParam("cc", e.target.value, "")}>
              <option value="">{t("od.allCc")}</option>
              {d!.cost_centers.map((c) => <option key={c.name} value={c.name}>{c.label}</option>)}
            </select>
          </div>
        )}
        <div className="od-fgroup od-push">
          <span className="od-flabel">{t("od.view")}</span>
          <div className="seg" role="group" aria-label={t("od.view")}>
            {VIEWS.map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setParam("view", v, "growth")}>
                {t(`od.v.${v}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {res.error && <ErrorBox error={res.error} onRetry={() => res.mutate()} />}
      {!d && res.isLoading && <DashboardLoading />}
      {d && <Body d={d} view={view} cur={cur} busy={res.isValidating} />}
    </div>
  );
}

/* ── Body ────────────────────────────────────────────────────────────── */

function Body({ d, view, cur, busy }: { d: Payload; view: View; cur: string; busy: boolean }) {
  const nav = useNavigate();
  const scoped = !!d.cost_center;

  return (
    <div className="od-body" aria-busy={busy}>
      <ProfitCard d={d} cur={cur} />
      <div className="fin-reconcile">
        {d.ageing.receivable && (
          <button type="button" onClick={() => nav("/receivables")}>
            <span>{t("cd.col.receivables")} · {t("od.today")}</span>
            <strong>{cur} <bdi dir="ltr">{money(d.ageing.receivable.overdue)}</bdi> ↗</strong>
          </button>
        )}
        {d.ageing.payable && (
          <button type="button" onClick={() => nav("/payables")}>
            <span>{t("fin.payables")} · {t("od.today")}</span>
            <strong>{cur} <bdi dir="ltr">{money(d.ageing.payable.overdue)}</bdi> ↗</strong>
          </button>
        )}
        {d.flows.received && d.flows.paid && (
          <button type="button" onClick={() => nav("/payments")}>
            <span>{t("fin.net")} · {periodLabel(d.period)}</span>
            <strong>{cur} <bdi dir="ltr">{money(d.flows.received.value - d.flows.paid.value)}</bdi> ↗</strong>
          </button>
        )}
      </div>
      <div className="fin-pair">
        <PnlCard d={d} view={view} cur={cur} />
        <CashCard d={d} cur={cur} />
      </div>
      <FlowTiles d={d} view={view} cur={cur} />
      <div className={d.pnl ? "od-row od-row-3" : "od-row od-row-1-1"}>
        {d.pnl && <Card title={t("od.chart.report")} hint={cur}>
          <div className="fin-breakdown">
            {[
              [t("od.revenue"), d.pnl.revenue],
              [t("od.cogs"), d.pnl.cogs],
              [t("od.grossProfit"), d.pnl.revenue-d.pnl.cogs],
              [t("od.opex"), d.pnl.expenses-d.pnl.cogs],
              [t("od.np"), d.pnl.revenue-d.pnl.expenses],
            ].map(([label, amount])=><div key={label}><span>{label}</span><b dir="ltr">{money(amount)}</b></div>)}
          </div>
        </Card>}
        <BankCard d={d} cur={cur} scoped={scoped} />
        <VatCard d={d} cur={cur} scoped={scoped} />
      </div>

      <div className="od-row od-row-1-1">
        <AgeCard title={t("od.ar")} data={d.ageing.receivable} cur={cur} link={t("od.viewAr")} onLink={() => nav("/receivables")} />
        <AgeCard title={t("od.ap")} data={d.ageing.payable} cur={cur} link={t("od.viewAp")} onLink={() => nav("/payables")} />
      </div>

      <div className={`od-row ${d.budget ? "od-row-3" : "od-row-1-1"}`}>
        {d.budget && <BudgetCard budget={d.budget} cur={cur} />}
        <ShareCard
          title={t("od.topCust")}
          rows={d.top_customers.map((r) => ({ key: r.name, label: r.label, value: r.value }))}
          total={d.pnl?.revenue ?? d.flows.invoiced?.value ?? 0}
          of={t("od.ofRevenue")} colour={C.rev} cur={cur}
        />
        <ShareCard
          title={t("od.topExp")}
          rows={d.top_expenses.map((r) => ({ key: r.account, label: r.label, value: r.value }))}
          total={d.pnl?.expenses ?? 0}
          of={t("od.ofExpenses")} colour={C.exp} cur={cur}
        />
      </div>

      <div className="od-row od-row-1-1">
        <Card title={t("od.overdueInv")} hint={<button type="button" className="btn quiet sm" onClick={() => nav("/receivables")}>{t("dash.viewAll")}</button>}>
          {d.overdue_invoices.length === 0 ? <Empty label={t("od.noOverdue")} /> : d.overdue_invoices.map((r) => (
            <button type="button" key={r.name} className="qrow" onClick={() => nav(`/invoices/${encodeURIComponent(r.name)}`)}>
              <span>
                <span className="qtitle">{r.name}</span>
                <span className="qsub">{r.party}</span>
              </span>
              <span className="qmeta">
                <Pill cls={r.days > 60 ? "p-overdue" : r.days > 30 ? "p-warn" : "p-open"}>{r.days === 1 ? t("od.dayLate") : fill(t("od.daysLate"), { n: r.days })}</Pill>
                <span className="qamt">{r.currency && r.currency !== cur ? `${r.currency} ` : ""}{money(r.amount)}</span>
              </span>
            </button>
          ))}
        </Card>
        <Card title={t("od.billsDue")} hint={<button type="button" className="btn quiet sm" onClick={() => nav("/payables")}>{t("dash.viewAll")}</button>}>
          {d.bills_due.length === 0 ? <Empty label={t("od.noBills")} /> : d.bills_due.map((r) => (
            <button type="button" key={r.name} className="qrow" onClick={() => nav(`/purchase-invoices/${encodeURIComponent(r.name)}`)}>
              <span>
                <span className="qtitle">{r.name}</span>
                <span className="qsub">{r.party}</span>
              </span>
              <span className="qmeta">
                <Pill cls={r.days <= 1 ? "p-warn" : "p-open"}>{daysText(r.days)}</Pill>
                <span className="qamt">{r.currency && r.currency !== cur ? `${r.currency} ` : ""}{money(r.amount)}</span>
              </span>
            </button>
          ))}
        </Card>
      </div>

      <ComplianceStrip d={d} cur={cur} />
    </div>
  );
}

function ProfitCard({ d, cur }: { d: Payload; cur: string }) {
  const p = d.pnl;
  const profit = p && p.revenue - p.expenses;
  const previous = p && p.prev.revenue - p.prev.expenses;
  const netMargin = p && margin(p.revenue - p.expenses, p.revenue);
  const metrics = [
    { label: t("od.np"), value: profit, prev: previous },
    { label: t("od.revenue"), value: p?.revenue, prev: p?.prev.revenue },
    { label: t("od.expenses"), value: p?.expenses, prev: p?.prev.expenses },
    { label: t("od.bank"), value: d.bank?.accounts.length ? d.bank.total : null, prev: null },
  ];
  return <section className="fin-band fin-result">
    {metrics.map(({label,value,prev}, i) => (
      <div key={label}>
        <span>{label} · {cur}</span>
        <strong dir="ltr" className={value != null && value < 0 ? "fin-loss" : ""}>{value == null ? "—" : money(value)}</strong>
        <small>{i === 3 ? !d.bank ? t("od.noAccess") : !d.bank.accounts.length ? t("od.noBank") : [t("od.today"), date(d.today), d.cost_center && t("od.companyWide")].filter(Boolean).join(" · ")
          : value == null || prev == null ? t("od.noLedger")
          : i === 0 ? t("od.netMargin") + " " + (netMargin == null ? "—" : pctText(netMargin))
          : <>{deltaText(change(value, prev))} · {fill(t("od.vsPrev"), {v: money(prev)})}</>}</small>
      </div>
    ))}
  </section>;
}

function BankCard({ d, cur, scoped }: { d: Payload; cur: string; scoped: boolean }) {
  const b = d.bank;
  return (
    <section className="card od-pad od-mini">
      <span className="od-k">{t("od.bank")} <span className="od-muted">· {t("od.today")}</span></span>
      {!b ? <p className="od-note">{t("od.noAccess")}</p> : b.accounts.length === 0 ? <p className="od-note">{t("od.noBank")}</p> : (
        <>
          <div className="od-big3"><span className="cur">{cur}</span>{money(b.total)}</div>
          <div className="od-lines">
            {orderedAccounts(b.accounts).map((a) => (
              <div key={a.name}><span>{a.label}</span><b className="num">{money(a.balance)}</b></div>
            ))}
          </div>
        </>
      )}
      {scoped && b && <p className="od-note">{t("od.companyWide")}</p>}
    </section>
  );
}

function VatCard({ d, cur, scoped }: { d: Payload; cur: string; scoped: boolean }) {
  const nav = useNavigate();
  const v = d.vat;
  const filed = v?.filed || v?.status === "Filed";
  const refund = !!v && v.amount < 0;
  return (
    <section className="card od-pad od-mini">
      <span className="od-k">{t("od.vat")}{v?.period_start && v.period_end ? ` · ${date(v.period_start)} – ${date(v.period_end)}` : ""}</span>
      {!v ? <p className="od-note">{t("od.noVat")}</p> : (
        <>
          <div className="od-big3">
            <span className="cur">{v.currency || cur}</span>{money(Math.abs(v.amount))}
            {!filed && v.amount !== 0 && <Pill cls={refund ? "p-done" : "p-warn"}>{refund ? t("od.vatRefund") : t("od.vatPayable")}</Pill>}
          </div>
          <p className="od-muted">{filed ? t("ad.vat.filed") : v.due_date ? `${date(v.due_date)} · ${daysText(v.days)}` : "—"}</p>
          <button type="button" className="btn quiet sm od-start" onClick={() => nav(`/vat-201/${encodeURIComponent(v.name)}`)}>{t("od.open")}</button>
        </>
      )}
      {scoped && v && <p className="od-note">{t("od.companyWide")}</p>}
    </section>
  );
}

/* ── Money tiles ─────────────────────────────────────────────────────── */

function FlowTiles({ d, view, cur }: { d: Payload; view: View; cur: string }) {
  const nav = useNavigate();
  const f = d.flows;
  const rev = f.invoiced?.value ?? 0;
  const gm = d.pnl && margin(d.pnl.revenue - d.pnl.cogs, d.pnl.revenue);
  const tiles: {
    key: keyof Payload["flows"]; colour: string; upGood: boolean; to: string; ratio: number | null;
  }[] = [
    { key: "invoiced", colour: C.rev,    upGood: true,  to: "/invoices",             ratio: gm },
    { key: "bills",    colour: C.exp,    upGood: false, to: "/purchase-invoices",     ratio: f.bills && rev ? (f.bills.value / rev) * 100 : null },
    { key: "received", colour: C.cashIn, upGood: true,  to: "/payments?type=Receive", ratio: f.received && rev ? (f.received.value / rev) * 100 : null },
    { key: "paid",     colour: C.opex,   upGood: false, to: "/payments?type=Pay",     ratio: f.paid && f.bills?.value ? (f.paid.value / f.bills.value) * 100 : null },
  ];

  return (
    <div className="od-kpis">
      {tiles.map((tl) => {
        const flow = f[tl.key];
        const dlt = flow ? change(flow.value, flow.prev) : null;
        return (
          <button key={tl.key} type="button" className="od-kpi" disabled={!flow} onClick={() => nav(tl.to)}>
            <span className="od-k">{t(`od.${tl.key}`)}</span>
            <span className="od-kpi-v"><span className="cur">{cur}</span>{flow ? money(flow.value) : "—"}</span>
            <span className="od-kpi-f">
              {!flow ? t("od.noAccess")
                : view === "growth" ? (
                  flow.prev > 0
                    ? <>
                        {dlt != null && (
                          <span className={`delta ${(dlt >= 0) === tl.upGood ? "up" : "down"}`}>{deltaText(dlt)}</span>
                        )}
                        {" "}{fill(t("od.vsPrev"), { v: `${cur} ${money(flow.prev)}` })}
                      </>
                    : t("od.noPrior")
                ) : view === "report" ? (
                  <>{fill(t(`od.cnt.${tl.key}`), { n: flow.count })} · {fill(t("od.prevWas"), { v: `${cur} ${money(flow.prev)}` })}</>
                ) : (
                  <span className="od-ratio">
                    <span>{t(`od.r.${tl.key}`)} <b>{tl.ratio == null ? "—" : pctText(tl.ratio)}</b></span>
                    <span className="od-meter"><i style={{ width: `${Math.max(0, Math.min(100, tl.ratio ?? 0))}%`, background: tl.colour }} /></span>
                  </span>
                )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ── Charts row ──────────────────────────────────────────────────────── */

function PnlCard({ d, view, cur }: { d: Payload; view: View; cur: string }) {
  const p = d.pnl;
  const title = t(`od.chart.${view}`);
  if (!p) {
    return <Card title={title}><p className="od-note">{t("od.noLedger")}</p></Card>;
  }
  const profit = p.revenue_by_month.map((r, i) => r - p.expenses_by_month[i]);
  const margins = p.revenue_by_month.map((r, i) => margin(profit[i], r));

  if (view === "report") {
    const np = p.revenue - p.expenses, npPrev = p.prev.revenue - p.prev.expenses;
    const gp = p.revenue - p.cogs, gpPrev = p.prev.revenue - p.prev.cogs;
    const nm = margin(np, p.revenue), nmPrev = margin(npPrev, p.prev.revenue);
    const rows: [string, number, number, boolean][] = [
      [t("od.revenue"), p.revenue, p.prev.revenue, false],
      [t("od.cogs"), p.cogs, p.prev.cogs, false],
      [t("od.grossProfit"), gp, gpPrev, true],
      [t("od.opex"), p.expenses - p.cogs, p.prev.expenses - p.prev.cogs, false],
      [t("od.np"), np, npPrev, true],
    ];
    return (
      <Card title={title} hint={<span className="od-muted">{date(d.period.start)} – {date(d.period.end)} · {date(d.period.prev_start)} – {date(d.period.prev_end)}</span>}>
        <div className="od-pl">
          <div className="od-pl-h"><span>{t("od.pl.line")}</span><span>{t("od.pl.this")}</span><span>{t("od.pl.prev")}</span><span>{t("od.pl.change")}</span></div>
          {rows.map(([label, a, b, bold]) => (
            <div key={label} className={`od-pl-r${bold ? " b" : ""}`}>
              <span>{label}</span>
              <span className="num">{cur} {whole(a)}</span>
              <span className="num od-muted">{cur} {whole(b)}</span>
              <span className="num od-muted">{deltaText(change(a, b))}</span>
            </div>
          ))}
          <div className="od-pl-r">
            <span>{t("od.netMargin")}</span>
            <span className="num">{nm == null ? "—" : pctText(nm)}</span>
            <span className="num od-muted">{nmPrev == null ? "—" : pctText(nmPrev)}</span>
            <span className="num od-muted">{nm == null || nmPrev == null ? "—" : (nm >= nmPrev ? "+" : "−") + fill(t("od.pts"), { n: pctText(Math.abs(nm - nmPrev)).replace("%", "") })}</span>
          </div>
        </div>
      </Card>
    );
  }

  return <Performance title={view === "margin" ? t("od.netMargin") : title}
    months={d.months} unit={view === "margin" ? "%" : cur} end={d.today}
    series={view === "margin" ? [
      {label: t("od.netMargin"), values:margins, colour:C.profit},
    ] : [
      {label:t("od.revenue"), values:p.revenue_by_month, colour:C.rev},
      {label:t("od.expenses"), values:p.expenses_by_month, colour:C.exp},
      {label:t("od.np"), values:profit, colour:C.profit},
    ]} />;
}

function CashCard({d, cur}: {d: Payload; cur: string}) {
  const {received, paid} = d.flows;
  if (!received || !paid) return <Card title={t("fin.payments")}><p>{t("od.noAccess")}</p></Card>;
  return <Performance title={t("fin.payments")} months={d.months} end={d.today} unit={cur}
    series={[
      {label:t("od.received"), values:received.by_month, colour:C.cashIn},
      {label:t("od.paid"), values:paid.by_month, colour:C.exp},
      {label:t("fin.net"), values:received.by_month.map((v,i)=>v-paid.by_month[i]), colour:C.profit},
    ]} />;
}

/* ── Ageing, budget, shares ──────────────────────────────────────────── */

function AgeCard({ title, data, cur, link, onLink }: {
  title: string; data: Ageing | null; cur: string; link: string; onLink: () => void;
}) {
  const labels = [0, 1, 2, 3, 4].map((i) => t(`od.age.${i}`));
  return (
    <Card title={title} hint={<button type="button" className="btn quiet sm" onClick={onLink}>{link}</button>}>
      {!data ? <p className="od-note">{t("fin.ageUnavailable")}</p> : data.total === 0 ? <Empty label={t("od.none")} /> : (
        <div className="od-age">
          <div className="od-age-top">
            <div><span className="od-k">{t("od.total")}</span><b className="od-val num">{cur} {whole(data.total)}</b></div>
            <div>
              <span className="od-k">{t("od.overdue")}</span>
              <b className="od-val num od-bad">{cur} {whole(data.overdue)}</b>
              <span className="od-muted"> ({pctText((data.overdue / data.total) * 100)})</span>
            </div>
          </div>
          <SplitBar ariaLabel={title} height={16} segments={data.buckets.map((v, i) => ({ label: labels[i], value: v, colour: C.age[i] }))} />
          <div className="od-age-grid">
            {data.buckets.map((v, i) => (
              <div key={i}>
                <span className="od-muted"><i className="sw" style={{ background: C.age[i] }} />{labels[i]}</span>
                <b className="num">{whole(v)}</b>
                <span className="od-muted num">{pctText((v / data.total) * 100)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

function BudgetCard({ budget, cur }: { budget: NonNullable<Payload["budget"]>; cur: string }) {
  const tv = change(budget.total_actual, budget.total_budget);
  return (
    <Card
      title={t("od.budget")}
      hint={tv == null ? undefined : <Pill cls={tv > 0 ? "p-warn" : "p-done"}>{varianceText(tv)}</Pill>}
    >
      <div className="od-budget">
        {budget.rows.map((r) => {
          const v = change(r.actual, r.budget);
          const over = (v ?? 0) > 0.05;
          return (
            <div key={r.account}>
              <div className="od-brow">
                <span>{r.label}</span>
                <span className={over ? "od-warn" : "od-muted"}>{v == null ? "—" : varianceText(v)}</span>
              </div>
              <div className="od-btrack">
                <i style={{ width: `${Math.min(100, r.budget ? (r.actual / r.budget) * 80 : 0)}%`, background: over ? "var(--warn)" : "var(--brand)" }} />
                <b />
              </div>
              <span className="od-muted num">{fill(t("od.actualOf"), { a: `${cur} ${whole(r.actual)}`, b: whole(r.budget) })}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function varianceText(v: number): string {
  if (Math.abs(v) <= 0.05) return t("od.onBudget");
  return fill(t(v > 0 ? "od.over" : "od.under"), { n: pctText(Math.abs(v)).replace("%", "") });
}

function ShareCard({ title, rows, total, of, colour, cur }: {
  title: string; rows: { key: string; label: string; value: number }[]; total: number; of: string; colour: string; cur: string;
}) {
  const top = rows[0]?.value || 1;
  return (
    <Card title={title}>
      {rows.length === 0 ? <Empty label={t("od.none")} /> : (
        <div className="od-share">
          {rows.map((r) => (
            <div key={r.key}>
              <div className="od-brow"><span className="od-ellip">{r.label}</span><b className="num">{cur} {whole(r.value)}</b></div>
              <div className="od-hb"><i style={{ width: `${(r.value / top) * 100}%`, background: colour }} /></div>
              {total > 0 && <span className="od-muted num">{pctText((r.value / total) * 100)} {of}</span>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ── Compliance ──────────────────────────────────────────────────────── */

function ComplianceStrip({ d, cur }: { d: Payload; cur: string }) {
  const nav = useNavigate();
  const r = d.readiness;
  const items = useMemo(() => d.deadlines.slice(0, 3), [d.deadlines]);
  return (
    <Card title={t("od.compliance")} bodyClass="od-cmp">
      {items.length === 0 && <div className="od-cmp-i"><p className="od-note">{t("od.noDeadlines")}</p></div>}
      {items.map((f) => (
        <button
          key={f.name} type="button" className="od-cmp-i"
          onClick={() => nav(f.kind === "ct" ? `/ct-filings/${encodeURIComponent(f.name)}` : `/vat-201/${encodeURIComponent(f.name)}`)}
        >
          <Pill cls={filingPill(f.days)}>{daysText(f.days)}</Pill>
          <b>{f.kind === "ct" ? t("od.k.ct") : t("od.k.vat")}</b>
          <span className="od-muted">
            {f.period_start && f.period_end ? `${date(f.period_start)} – ${date(f.period_end)}` : f.name}
          </span>
          <span className="num">
            {f.kind === "vat" && f.amount < 0
              ? `${t("od.vatRefund")} ${cur} ${money(-f.amount)}`
              : `${cur} ${money(f.amount)}`}
          </span>
        </button>
      ))}
      {r && (
        <button type="button" className="od-cmp-i" onClick={() => nav("/tax-settings")}>
          <Pill cls={r.done === r.total ? "p-done" : "p-warn"}>{r.done} / {r.total}</Pill>
          <b>{t("od.readiness")}</b>
          <span className="od-muted">
            {r.done === r.total ? t("od.readyAll") : fill(t("od.readyMissing"), { n: r.total - r.done })}
          </span>
          {r.missing.length > 0 && <span className="od-muted">{r.missing.join(" · ")}</span>}
        </button>
      )}
    </Card>
  );
}
