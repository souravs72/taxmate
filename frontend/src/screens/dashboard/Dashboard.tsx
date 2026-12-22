import { useState } from "react";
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

import { ArrowUpRight, Plus } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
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
import "./owner.css";
import Performance from "./Performance";
import { cashAfterBills, closingBalances, margin, orderedAccounts } from "./financial";
import { canWrite } from "../../lib/roles";

/* ── Payload ─────────────────────────────────────────────────────────── */

type Flow = { value: number; count: number; prev: number; prev_count: number; by_month: number[] };
type Ageing = { total: number; overdue: number; due_soon?: number; buckets: number[] };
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
  bank: null | { total: number; movement?: number[]; accounts: { name: string; label: string; balance: number; type?: "Bank" | "Cash" }[]; company_wide: boolean };
  ageing: { receivable: Ageing | null; payable: Ageing | null };
  budget: null | { rows: { account: string; label: string; budget: number; actual: number }[]; total_budget: number; total_actual: number };
  top_customers: { name: string; label: string; value: number }[];
  top_expenses: { account: string; label: string; value: number }[];
  overdue_invoices: { name: string; party: string; amount: number; currency?: string; due_date: string; days: number }[];
  bills_due: { name: string; party: string; amount: number; currency?: string; due_date: string; days: number }[];
  deadlines: Filing[];
};

type Period = "month" | "quarter" | "year";
type View = "growth" | "report" | "margin";
const PERIODS: Period[] = ["month", "quarter", "year"];
const DEFAULT_PERIOD: Period = "month";
const VIEWS: View[] = ["growth", "report", "margin"];

/* ── Colours (tokens; see dashboard.css) ─────────────────────────────── */

const C = {
  rev: "var(--fin-revenue)",
  exp: "var(--fin-expense)",
  profit: "var(--fin-line)",
  cashIn: "var(--fin-income)",
  age: [0, 1, 2, 3, 4].map(i => `var(--ca-age-${i})`),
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

/** Home screen: the owner, the accountant, or the all-clients view (see DashSwitch). */
export default function Dashboard() {
  const mode = useDashMode();
  const session = useSession();
  if (!mode) return <div className="odash"><DashboardLoading /></div>;
  if (mode === "clients") return <ClientsDashboard />;
  return mode === "accountant" ? <AccountantDashboard key={JSON.stringify([session.user, session.company])} /> : <OwnerDashboard key={JSON.stringify([session.user, session.company])} />;
}

function OwnerDashboard() {
  const nav = useNavigate();
  const session = useSession();
  const [params, setParams] = useSearchParams();

  const period = PERIODS.find(key => key === params.get("period")) ?? DEFAULT_PERIOD;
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
    { keepPreviousData: true },
  );
  const d = res.data?.message;
  const cur = d?.currency || session.currency || "";
  const headTitle = d?.company || session.company || t("nav.dashboard");
  const pending = !!d && (d.period.key !== period || (d.cost_center ?? "") !== costCenter);
  const sections = ["overview", "cash", "openItems", "rankings"] as const;
  const section = sections.find(key => key === params.get("section")) ?? "overview";
  const showPeriod = section === "overview" || section === "rankings";
  const chooseSection = (value: string) => setParam("section", value, "overview");

  return (
    <div className="odash odash-owner">
      <PageHead title={t("owner.overview")} sub={headTitle} viewControls={<DashSwitch />}
        actions={canWrite(session) && <>
          <button type="button" className="btn ghost" onClick={() => nav("/payments/new")}>{t("hub.receive")}</button>
          <button type="button" className="btn ghost" onClick={() => nav("/purchase-invoices/new")}>{t("od.newBill")}</button>
          <button type="button" className="btn ca-primary" onClick={() => nav("/invoices/new")}><Plus size={16} aria-hidden />{t("hub.newSale")}</button>
        </>}
      />
      <div className="ca-workspace" aria-busy={res.isValidating}>
        <nav className="ca-nav" aria-label={t("owner.overview")}>
          {sections.map(key => (
            <button type="button" key={key} aria-current={section === key ? "page" : undefined}
              onClick={() => chooseSection(key)}>{t(`owner.tab.${key}`)}</button>
          ))}
          <select className="ca-view-select" aria-label={t("owner.overview")} value={section}
            onChange={event => chooseSection(event.target.value)}>
            {sections.map(key => <option key={key} value={key}>{t(`owner.tab.${key}`)}</option>)}
          </select>
          {showPeriod ? <div className="owner-filters">
            {d && d.cost_centers.length > 0 && (
              <select id="od-cc" aria-label={t("od.costCenter")} value={costCenter} onChange={e => setParam("cc", e.target.value, "")}>
                <option value="">{t("od.allCc")}</option>
                {d.cost_centers.map(c => <option key={c.name} value={c.name}>{c.label}</option>)}
              </select>
            )}
            <select aria-label={t("od.period")} value={period} onChange={e => setParam("period", e.target.value, DEFAULT_PERIOD)}>
              {PERIODS.map(p => <option key={p} value={p}>{t(`od.p.${p}`)}</option>)}
            </select>
          </div> : d && <time dateTime={d.today}>{date(d.today)}</time>}
        </nav>
        {pending && <div className="owner-live" role="status">{t(res.error ? "owner.previousSelection" : "owner.updating")}</div>}
        {res.error && <ErrorBox error={res.error} onRetry={() => res.mutate()} />}
        {!d && res.isLoading && <DashboardLoading />}
        {d && section === "overview" && (
          <div className="owner-overview">
            <section className="owner-panel owner-statement">
              <div className="owner-panel-header">
                <div>
                  <h2>{t("owner.performance")} <small>· {cur}</small></h2>
                  <p>{periodLabel(d.period)}{d.cost_center && ` · ${d.cost_centers.find(c => c.name === d.cost_center)?.label ?? d.cost_center}`}</p>
                </div>
                <div className="owner-views" role="group" aria-label={t("od.view")}>
                  {VIEWS.map(v => (
                    <button key={v} type="button" aria-pressed={v === view} onClick={() => setParam("view", v, "growth")}>{t(`od.v.${v}`)}</button>
                  ))}
                </div>
              </div>
              <ProfitCard d={d} />
              <PnlCard d={d} view={view} cur={cur} />
            </section>
            <LiquidityPanel d={d} cur={cur} onOpen={() => chooseSection("cash")} />
            <OpenDocuments d={d} cur={cur} />
            <FilingPanel d={d} cur={cur} />
          </div>
        )}
        {d && section === "cash" && <div className="owner-overview">
          <CashCard d={d} cur={cur} />
          <BankCard d={d} cur={cur} scoped={!!d.cost_center} />
        </div>}
        {d && section === "openItems" && <div className="od-row od-row-1-1">
          <AgeCard title={t("ar.title")} data={d.ageing.receivable} cur={cur} link={t("od.viewAr")} onLink={() => nav("/receivables")} />
          <AgeCard title={t("ap.title")} data={d.ageing.payable} cur={cur} link={t("od.viewAp")} onLink={() => nav("/payables")} />
          <OpenDocuments d={d} cur={cur} />
          <OpenDocuments d={d} cur={cur} bills />
        </div>}
        {d && section === "rankings" && <>
          <div className="od-row od-row-1-1">
            <RankingPanel
              title={t("od.topCust")}
              rows={d.top_customers.map(r => ({ key: r.name, label: r.label, value: r.value }))}
              colour={C.rev} cur={cur} period={periodLabel(d.period)} base="/customers"
            />
            <RankingPanel
              title={t("od.topExp")}
              rows={d.top_expenses.map(r => ({ key: r.account, label: r.label, value: r.value }))}
              colour={C.exp} cur={cur} period={periodLabel(d.period)} base="/accounts"
            />
          </div>
          {d.budget && <BudgetCard budget={d.budget} cur={cur} />}
        </>}
      </div>
    </div>
  );
}

function OpenDocuments({ d, cur, bills = false }: { d: Payload; cur: string; bills?: boolean }) {
  const items = bills ? d.bills_due : d.overdue_invoices;
  const ageing = bills ? d.ageing.payable : d.ageing.receivable;
  const amount = bills ? ageing?.due_soon : ageing?.overdue;
  return (
    <section className="owner-panel owner-documents">
      <div className="owner-panel-header">
        <div>
          <h2>{t(bills ? "fin.dueNext7" : "fin.oldestInvoices")}</h2>
          {amount != null && <p>{t(bills ? "od.total" : "cd.col.receivables")} · {cur} {money(amount)}</p>}
        </div>
        <Link className="ca-link" to={bills ? "/payables" : "/receivables"}>{t("dash.viewAll")} <ArrowUpRight size={15} aria-hidden /></Link>
      </div>
      {!ageing ? <Empty label={t("fin.ageUnavailable")} /> : !items.length ? <Empty label={t(bills ? "od.noBills" : "od.noOverdue")} /> : (
        <ul className="owner-records">
          {items.map(r => (
            <li key={r.name}>
              <Link to={`${bills ? "/purchase-invoices" : "/invoices"}/${encodeURIComponent(r.name)}`}>
                <span>{r.party}<small>{r.name} · {date(r.due_date)}</small></span>
                <span className="owner-record-value">
                  <bdi dir="ltr">{r.currency || cur} {money(r.amount)}</bdi>
                  <small className={bills ? undefined : "owner-negative"}>{bills ? daysText(r.days) : r.days === 1 ? t("od.dayLate") : fill(t("od.daysLate"), { n: r.days })}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CashHistory({ cash, movement, months }: { cash: number; movement: number[]; months: string[] }) {
  const [index, setIndex] = useState<number | null>(null);
  const balances = closingBalances(cash, movement);
  const selected = index ?? balances.length - 1;
  const low = Math.min(0, ...balances);
  const high = Math.max(0, ...balances);
  const points = balances.map((value, i) => [
    (i * 360) / (balances.length - 1),
    96 - ((value - low) * 88) / (high - low || 1),
  ]);
  const path = points.map(([x,y]) => `${x},${y}`).join(" ");
  const label = (key: string) => new Date(key + "-01T00:00:00").toLocaleDateString(getLocale(), { month: "short", year: "numeric" });
  const reading = label(months[selected]) + " · " + money(balances[selected]);
  return (
    <figure className="owner-history">
      <div className="owner-plot" dir="ltr" onMouseLeave={() => setIndex(null)}>
        <svg viewBox="0 0 360 104" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id="owner-cash-fill" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="var(--fin-mint)" stopOpacity=".32" />
              <stop offset="1" stopColor="var(--fin-mint)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon points={`0,104 ${path} 360,104`} fill="url(#owner-cash-fill)" />
          <polyline points={path} fill="none" stroke="var(--fin-mint)" strokeWidth="2.5" strokeLinejoin="round" />
          {points.map(([x,y], i) => <circle key={months[i]} cx={x} cy={y} r={i === selected ? 5 : 3} fill={i === selected ? "var(--fin-gold)" : "var(--fin-mint)"} stroke="var(--fin-panel)" />)}
        </svg>
        <input type="range" min={0} max={balances.length - 1} value={selected}
          aria-label={t("owner.monthlyCash")} aria-valuetext={reading}
          onMouseMove={event => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
            setIndex(Math.round(fraction * (balances.length - 1)));
          }}
          onChange={event => setIndex(event.target.valueAsNumber)} />
      </div>
      <figcaption dir="ltr"><span>{label(months[0])}</span><span>{index == null ? t("owner.monthlyCash") : reading}</span><span>{label(months[months.length - 1])}</span></figcaption>
    </figure>
  );
}

function LiquidityPanel({ d, cur, onOpen }: { d: Payload; cur: string; onOpen: () => void }) {
  const cash = d.bank?.accounts.length ? d.bank.total : undefined;
  const bills = d.ageing.payable;
  const remaining = cashAfterBills(cash, bills?.overdue, bills?.due_soon);
  const rows = [
    { label: t("fin.payables"), value: bills?.overdue },
    { label: t("fin.dueNext7"), value: bills?.due_soon },
  ];
  return (
    <section className="owner-panel owner-liquidity">
      <div className="owner-panel-header">
        <h2>{t("od.bank")} <small>· {cur}</small></h2>
        <button type="button" className="ca-link" onClick={onOpen}>{t("owner.accounts")} <ArrowUpRight size={16} aria-hidden /></button>
      </div>
      <div className="owner-balance">
        <strong className={cash != null && cash < 0 ? "owner-negative" : undefined}><bdi dir="ltr">{cash == null ? "—" : money(cash)}</bdi></strong>
        <small>{cash == null ? t(d.bank ? "od.noBank" : "od.noAccess") : `${date(d.today)} · ${t("owner.companyWide")}`}</small>
      </div>
      {cash != null && d.bank?.movement && d.bank.movement.length > 1 && (
        <CashHistory cash={cash} movement={d.bank.movement} months={d.months} />
      )}
      <dl className="owner-obligations">
        {rows.map(({ label, value }) => (
          <div key={label}>
            <dt>{value == null ? label : <Link to="/payables">{label}<ArrowUpRight size={14} aria-hidden /></Link>}</dt>
            <dd>{value == null ? t("owner.unavailable") : <bdi dir="ltr">{money(value)}</bdi>}</dd>
          </div>
        ))}
        {remaining != null && <div className="owner-residual">
          <dt>{t("owner.afterBills")}</dt>
          <dd className={remaining < 0 ? "owner-negative" : undefined}><bdi dir="ltr">{money(remaining)}</bdi></dd>
        </div>}
      </dl>
    </section>
  );
}

function ProfitCard({ d }: { d: Payload }) {
  const p = d.pnl;
  const profit = p && p.revenue - p.expenses;
  const previous = p && p.prev.revenue - p.prev.expenses;
  const netMargin = p && margin(p.revenue - p.expenses, p.revenue);
  const metrics = [
    { label: t("od.np"), value: profit, prev: previous },
    { label: t("od.revenue"), value: p?.revenue, prev: p?.prev.revenue },
    { label: t("od.expenses"), value: p?.expenses, prev: p?.prev.expenses },
  ];
  return (
    <dl className="owner-metrics">
      {metrics.map(({ label, value, prev }, i) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className={value != null && value < 0 ? "owner-negative" : undefined}>
            <bdi dir="ltr">{value == null ? "—" : money(value)}</bdi>
          </dd>
          <small>{value == null || prev == null ? t("od.noLedger")
            : i === 0 ? `${t("od.netMargin")} ${netMargin == null ? "—" : pctText(netMargin)}`
            : `${prev ? deltaText(change(value, prev)) + " · " : ""}${fill(t("od.vsPrev"), { v: money(prev) })}`}</small>
        </div>
      ))}
    </dl>
  );
}

function BankCard({ d, cur, scoped }: { d: Payload; cur: string; scoped: boolean }) {
  const bank = d.bank;
  return (
    <section className="owner-panel owner-ledger">
      <div className="owner-panel-header">
        <div><h2>{t("od.bank")}</h2><p>{date(d.today)}{scoped && ` · ${t("owner.companyWide")}`}</p></div>
      </div>
      {!bank || bank.accounts.length === 0 ? <Empty label={t(bank ? "od.noBank" : "od.noAccess")} /> : (
        <>
          <div className="owner-ledger-total">
            <span>{t("owner.netBalance")}</span>
            <strong className={bank.total < 0 ? "owner-negative" : undefined}>{cur} <bdi dir="ltr">{money(bank.total)}</bdi></strong>
          </div>
          <ul className="owner-records">
            {orderedAccounts(bank.accounts).map(account => (
              <li key={account.name}>
                <Link to={`/accounts/${encodeURIComponent(account.name)}`}>
                  <span>{account.label}{account.type && <small>{t(account.type === "Bank" ? "owner.bankAccount" : "owner.cashAccount")}</small>}</span>
                  <bdi dir="ltr" className={account.balance < 0 ? "owner-negative" : undefined}>{money(account.balance)}</bdi>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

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
      <Card title={title}>
        <p className="owner-comparison">{t("od.pl.prev")} · {date(d.period.prev_start)} – {date(d.period.prev_end)}</p>
        <div className="od-pl">
          <div className="od-pl-h"><span>{t("od.pl.line")}</span><span>{t("od.pl.this")}</span><span>{t("od.pl.prev")}</span><span>{t("od.pl.change")}</span></div>
          {rows.map(([label, a, b, bold]) => (
            <div key={label} className={`od-pl-r${bold ? " b" : ""}`}>
              <span>{label}</span>
              <span className="num">{cur} {money(a)}</span>
              <span className="num od-muted">{cur} {money(b)}</span>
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

  return <Performance embedded title={view === "margin" ? t("od.netMargin") : title}
    months={d.months} unit={view === "margin" ? "%" : cur} end={d.today}
    series={view === "margin" ? [
      {label: t("od.netMargin"), values:margins, colour:C.profit},
    ] : [
      {label:t("od.revenue"), values:p.revenue_by_month, colour:C.rev},
      {label:t("od.expenses"), values:p.expenses_by_month, colour:C.exp},
      {label:t("od.np"), values:profit, colour:C.profit},
    ]} />;
}

function CashCard({ d, cur }: { d: Payload; cur: string }) {
  if (!d.bank?.movement) {
    return <Card title={t("fin.cashMovement")}><p className="od-note">{t(!d.bank ? "od.noLedger" : d.bank.accounts.length ? "owner.unavailable" : "od.noBank")}</p></Card>;
  }
  return <Performance title={t("fin.cashMovement")} months={d.months} end={d.today} unit={cur}
    series={[{ label: t("fin.netCashMovement"), values: d.bank.movement, colour: C.cashIn }]} />;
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
            <div><span className="od-k">{t("od.total")}</span><b className="od-val num">{cur} {money(data.total)}</b></div>
            <div>
              <span className="od-k">{t("od.overdue")}</span>
              <b className="od-val num od-bad">{cur} {money(data.overdue)}</b>
              <span className="od-muted"> ({pctText((data.overdue / data.total) * 100)})</span>
            </div>
          </div>
          <SplitBar ariaLabel={title} height={16} segments={data.buckets.map((v, i) => ({ label: labels[i], value: v, colour: C.age[i] }))} />
          <div className="od-age-grid">
            {data.buckets.map((v, i) => (
              <div key={i}>
                <span className="od-muted"><i className="sw" style={{ background: C.age[i] }} />{labels[i]}</span>
                <b className="num">{money(v)}</b>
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

function RankingPanel({ title, rows, colour, cur, period, base }: {
  title: string; rows: { key: string; label: string; value: number }[]; colour: string; cur: string;
  period: string; base: "/customers" | "/accounts";
}) {
  const subtotal = rows.reduce((sum, row) => sum + row.value, 0);
  const share = new Intl.NumberFormat(getLocale(), { style: "percent", maximumFractionDigits: 1 });
  return (
    <section className="owner-panel owner-ranking">
      <div className="owner-panel-header">
        <div><h2>{title}</h2><p>{period}</p></div>
      </div>
      {subtotal <= 0 ? <Empty label={t("od.none")} /> : (
        <>
          <div className="owner-ledger-total">
            <span>{t("owner.shownSubtotal")}</span>
            <strong>{cur} <bdi dir="ltr">{money(subtotal)}</bdi></strong>
          </div>
          <p className="owner-ranking-caption">{t("owner.shareOfShown")}</p>
          <ol className="owner-records">
            {rows.map(row => {
              const fraction = row.value / subtotal;
              return (
                <li key={row.key}>
                  <Link to={`${base}/${encodeURIComponent(row.key)}`}>
                    <span>
                      {row.label}
                      <span className="owner-share-track" aria-hidden="true">
                        <i style={{ inlineSize: `${fraction * 100}%`, backgroundColor: colour }} />
                      </span>
                    </span>
                    <span className="owner-record-value">
                      <bdi dir="ltr">{money(row.value)}</bdi>
                      <small>{share.format(fraction)}</small>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}

function FilingPanel({ d, cur }: { d: Payload; cur: string }) {
  return (
    <section className="owner-panel owner-filings-detail">
      <div className="owner-panel-header">
        <div><h2>{t("owner.filing")}</h2><p>{t("od.compliance")}</p></div>
      </div>
      {d.deadlines.length === 0 ? <Empty label={t("od.noDeadlines")} /> : (
        <ul className="owner-records">
          {d.deadlines.map(f => (
            <li key={f.name}>
              <Link to={`${f.kind === "ct" ? "/ct-filings" : "/vat-201"}/${encodeURIComponent(f.name)}`}>
                <span>
                  {t(f.kind === "ct" ? "od.k.ct" : "od.k.vat")}
                  {f.period_start && f.period_end && <small>{date(f.period_start)} – {date(f.period_end)}</small>}
                  <small>{t("owner.fileBy")} <time dateTime={f.due_date}>{date(f.due_date)}</time></small>
                </span>
                <span className="owner-record-value">
                  <Pill cls={filingPill(f.days)}>{daysText(f.days)}</Pill>
                  <bdi dir="ltr">{f.currency || cur} {money(f.kind === "vat" && f.amount < 0 ? -f.amount : f.amount)}</bdi>
                  <small>{f.amount < 0 && f.kind === "vat" ? t("od.vatRefund") : t("owner.returnAmount")}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
