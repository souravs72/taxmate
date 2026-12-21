import DashboardLoading from "./DashboardLoading";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowUpRight, BookOpenCheck, CalendarDays, CheckCircle2, ChevronDown, ChevronRight,
  CircleDashed, Clock3, Files, FileWarning, FileX2, Landmark, LockKeyhole, Plus, Wallet, type LucideIcon } from "lucide-react";
import AgeingProfile, { ageColors as AGE } from "./AgeingProfile";
import type { PartyAgeing } from "./ageing";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";

import { DT, METHOD, readableError } from "../../lib/frappe";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { date, money, daysBetween } from "../../lib/format";
import { getLocale } from "../../lib/i18n";
import { t, tStatus } from "../../i18n/strings";
import { Card, Empty, ErrorBox, PageHead, Pill } from "../../components/ui";
import { DashSwitch } from "./DashSwitch";
import "./dashboard.css";
import "./accountant.css";

/* ── Payload ─────────────────────────────────────────────────────────── */

type Step = {
  key: "bank" | "drafts" | "payments" | "depreciation" | "stock" | "vat" | "suspense" | "lock";
  ok: boolean; na: boolean;
  n?: number; accounts?: number; total?: number; amount?: number; diff?: number;
  status?: string; name?: string | null; frozen_till?: string | null; ready?: boolean;
};
type Health = {
  key: "trial_balance" | "suspense" | "receivable" | "payable" | "stock" | "after_filing" | "bad_accounts" | "round_off";
  ok: boolean; na?: boolean; amount?: number; diff?: number; n?: number; limit?: number;
  items?: { doctype: string; name: string; posting_date: string; return: string }[];
};
type Payload = {
  company: string;
  currency: string;
  today: string;
  month: string;
  months: { key: string; start: string; end: string; state: "locked" | "open" | "unlocked"; vat_filed: boolean | null }[];
  queues: {
    drafts: null | { total: number; by_doctype: Record<string, number> };
    unallocated: null | { count: number; amount: number };
    bank: null | { count: number; accounts: number };
    einvoice: null | { count: number; rejected: number; failed: number };
    data: null | { count: number; checks: number };
    late: null | { count: number; amount: number; oldest_days: number | null };
  };
  close: { month: string; start: string; end: string; done: number; total: number; steps: Step[] };
  vat: null | {
    log: null | {
      name: string; period_start: string; period_end: string; due_date: string | null; days: number | null;
      status: string; filed: boolean; generated_on: string | null; in_progress: boolean;
    };
    month_end?: string;
    boxes?: { box: string; legend: string; amount: number; vat: number; subtotal: number }[];
    net?: number;
    currency?: string;
    ledger?: null | { net: number; accounts: number; diff: number };
  };
  health: Health[] | null;
  banks: null | {
    account: string; label: string; type: string; currency: string; mask: string; bank_account: string | null;
    balance: number; unreconciled: number | null; unreconciled_amount: number | null;
    last_statement: string | null; reconciled_to: string | null;
  }[];
  unallocated: null | {
    count: number; amount: number; oldest_days: number | null;
    rows: {
      name: string; type: string; party_type: string; party: string; party_name: string; date: string;
      days: number; reference: string | null; amount: number; open_docs: number;
    }[];
  };
  fixes: null | {
    since: string; count: number;
    checks: { key: string; severity: "bad" | "warn"; count: number; amount?: number; names: { shown: string[]; more: number }; route: string }[];
  };
  ageing: { receivable: PartyAgeing | null; payable: PartyAgeing | null };
  einvoice: null | {
    accepted: number; pending: number; rejected: number; failed: number;
    issues: { log: string; status: "Rejected" | "Failed"; doctype: string; name: string; error: string; retries: number; auto_retry: boolean }[];
  };
  calendar: (
    | { kind: "vat" | "ct"; name: string; period_start: string | null; period_end: string | null; due_date: string; days: number | null; status?: string; amount: number; currency?: string | null; draft_status?: string }
    | { kind: "ubo"; name: string; status: string; last_reviewed: string | null; owners: number }
    | { kind: "readiness"; done: number; total: number; missing: string[] }
  )[];
};

/* ── Helpers ─────────────────────────────────────────────────────────── */

const fill = (s: string, vars: Record<string, string | number>) =>
  Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s);

/** SPA route of a document; the SPA never links into ERPNext desk except where noted. */
const ROUTE: Record<string, string> = {
  "Sales Invoice": "/invoices",
  "Purchase Invoice": "/purchase-invoices",
  "Payment Entry": "/payments",
  "Journal Entry": "/journals",
};
const docRoute = (doctype: string, name: string) => (ROUTE[doctype] ? `${ROUTE[doctype]}/${encodeURIComponent(name)}` : null);

/** TaxMate SPA bank reconciliation route (Phase 14). Router navigation, so the
 *  basename applies: /taxmate/bank-reconciliation on the web, /bank-reconciliation in the app. */
function useOpenBankRec() {
  const nav = useNavigate();
  return () => nav("/bank-reconciliation");
}

function monthName(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(getLocale(), { month: "long", year: "numeric" });
}

function daysText(days: number | null): string {
  if (days == null) return "—";
  if (days < 0) return t("dash.daysOverdue").replace("{n}", String(-days));
  if (days === 0) return t("dash.dueToday");
  if (days === 1) return t("od.dueTomorrow");
  return t("dash.dueIn").replace("{n}", String(days));
}

function duePill(days: number | null): string {
  if (days == null) return "p-flat";
  if (days < 0) return "p-overdue";
  if (days <= 14) return "p-warn";
  return "p-open";
}

const amt = (cur: string, v: number) => `${cur} ${money(v)}`;

/* ── Screen ──────────────────────────────────────────────────────────── */

export default function AccountantDashboard() {
  const nav = useNavigate();
  const openBankRec = useOpenBankRec();
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const month = params.get("month") ?? "";

  const res = useFrappeGetCall<{ message: Payload }>(
    METHOD.accountantDashboard,
    { month: month || undefined },
    session.user ? JSON.stringify(["accountant-dashboard", session.user, session.company, month]) : null,
    { keepPreviousData: true },
  );
  const d = res.data?.message;
  const cur = d?.currency || session.currency || "";
  const headTitle = d?.company || session.company || t("nav.dashboard");
  const selectedMonth = d?.months.some(option => option.key === month) ? month : d?.months.at(-1)?.key;
  const pending = d && d.month !== selectedMonth;

  const setMonth = (key: string, latest: string) => {
    const next = new URLSearchParams(params);
    if (key === latest) next.delete("month");
    else next.set("month", key);
    setParams(next, { replace: true });
  };

  const requested = params.get("view");
  const view = views.find(key => key === requested) ?? "overview";
  const workspace = useRef<HTMLDivElement>(null);
  const destination = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (destination.current == null) return;
    const target = (destination.current && document.getElementById(destination.current)) || workspace.current;
    destination.current = null;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }, [view]);
  const openView = (key: View, target = "") => {
    if (key === view) return;
    destination.current = target;
    const next = new URLSearchParams(params);
    if (key === "overview") next.delete("view");
    else next.set("view", key);
    setParams(next);
  };
  const picker = d && (
    <label className="ca-month">
      <CalendarDays size={16} aria-hidden />
      <select aria-label={t("ad.period")} value={selectedMonth} onChange={event => setMonth(event.target.value, d.months.at(-1)!.key)}>
        {d.months.map(m => <option key={m.key} value={m.key}>{monthName(m.key)}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden />
    </label>
  );

  return (
    <div className="odash adash">
      <PageHead title={t("ca.workspace")} sub={headTitle}
        viewControls={<DashSwitch />}
        actions={canWrite(session) && <>
          <button type="button" className="btn ghost" onClick={() => nav("/journals/new")}><Plus size={16} aria-hidden />{t("ad.journal")}</button>
          <button type="button" className="btn ca-primary" onClick={openBankRec}><Landmark size={16} aria-hidden />{t("ad.reconcileBank")}</button>
        </>}
      />
      {res.error && <ErrorBox error={res.error} onRetry={() => res.mutate()} />}
      {!d && res.isLoading && <DashboardLoading />}
      {d && (
        <div ref={workspace} tabIndex={-1} className="ca-workspace" aria-busy={res.isValidating}>
          <nav className="ca-nav" aria-label={t("ca.workspace")}>
            {views.map(key => (
              <button type="button" key={key} aria-current={key === view ? "page" : undefined}
                onClick={() => openView(key)}>{t(`ca.${key}`)}</button>
            ))}
            <select className="ca-view-select" aria-label={t("ca.workspace")} value={view}
              onChange={event => openView(event.target.value as View)}>
              {views.map(key => <option key={key} value={key}>{t(`ca.${key}`)}</option>)}
            </select>
            <time dateTime={d.today}>{date(d.today)}</time>
          </nav>
          {pending && (view === "overview" || view === "tax") &&
            <span role="status">{t(res.error ? "ca.monthFailed" : "ca.monthUpdating")}</span>}
          {view === "overview" && (
            <div className="ca-grid">
              <AgeingProfile ageing={d.ageing} currency={cur} onOpen={() => openView("ageing")} />
              <CloseCard d={d} cur={cur} picker={picker} openView={openView} />
              <ReviewQueue d={d} cur={cur} openView={openView} />
              <Schedule items={d.calendar} cur={cur} onOpen={() => openView("tax")} />
            </div>
          )}
          {view === "ledger" && <HealthCard health={d.health} cur={cur} today={d.today} />}
          {view === "bank" && <>
            <BankCard banks={d.banks} cur={cur} />
            <UnallocCard data={d.unallocated} cur={cur} />
          </>}
          {view === "ageing" && <>
            <PartyAgeCard title={t("ad.arByCustomer") + " · " + cur} col={t("ad.customer")} data={d.ageing.receivable} base="/customers" link={t("od.viewAr")} to="/receivables" />
            <PartyAgeCard title={t("ad.apBySupplier") + " · " + cur} col={t("ad.supplier")} data={d.ageing.payable} base="/suppliers" link={t("od.viewAp")} to="/payables" />
          </>}
          {view === "tax" && <>
            <VatCard d={d} cur={cur} picker={picker} />
            <FixesCard data={d.fixes} cur={cur} />
            <CalendarCard items={d.calendar} cur={cur} />
            {d.einvoice && <EInvoiceCard data={d.einvoice} onChange={() => void res.mutate()} />}
          </>}
        </div>
      )}
    </div>
  );
}

const views = ["overview", "ledger", "bank", "ageing", "tax"] as const;
type View = typeof views[number];
type OverviewProps = { d: Payload; cur: string; openView: (key: View, target?: string) => void };

function draftRoute(drafts: Payload["queues"]["drafts"]) {
  const top = Object.entries(drafts?.by_doctype ?? {}).sort((a, b) => b[1] - a[1])[0];
  return top && top[1] > 0 ? ROUTE[top[0]] : "/invoices";
}

function ReviewQueue({ d, cur, openView }: OverviewProps) {
  const nav = useNavigate();
  const q = d.queues;
  const issues: { label: string; note: string; value?: number; action: () => void; icon: LucideIcon }[] = [];
  for (const check of d.health ?? []) {
    if (check.na || check.ok) continue;
    const filed = check.key === "after_filing";
    issues.push({
      label: filed ? t("ca.post") : t(`ad.h.${check.key}`),
      note: filed ? t("ca.postSub") : healthText(check, cur),
      value: check.n, icon: BookOpenCheck, action: () => openView("ledger"),
    });
  }
  if (d.fixes?.count) issues.push({
    label: t("ca.fix"), note: d.fixes.checks.filter(c => c.count > 0).map(c => t(`ad.f.${c.key}`)).join(" · "),
    value: d.fixes.count, icon: FileWarning, action: () => openView("tax", "ad-fixes"),
  });
  if (q.einvoice?.count) issues.push({
    label: t("ad.q.einv"), note: fill(t("ad.q.einvSub"), { r: q.einvoice.rejected, f: q.einvoice.failed }),
    value: q.einvoice.count, icon: FileX2, action: () => openView("tax", "ad-einv"),
  });
  if (q.late?.count) issues.push({
    label: t("ca.old"), note: fill(t("ad.q.lateSub"), { v: amt(cur, q.late.amount), n: q.late.oldest_days ?? "—" }),
    value: q.late.count, icon: Clock3, action: () => nav("/receivables"),
  });
  if (q.bank?.count) issues.push({
    label: t("ad.q.bank"), note: fill(t("ad.q.bankSub"), { n: q.bank.accounts }),
    value: q.bank.count, icon: Landmark, action: () => openView("bank"),
  });
  if (q.unallocated?.count) issues.push({
    label: t("ad.q.unalloc"), note: fill(t("ad.q.unallocSub"), { v: amt(cur, q.unallocated.amount) }),
    value: q.unallocated.count, icon: Wallet, action: () => openView("bank", "ad-unalloc"),
  });
  if (q.drafts?.total) issues.push({
    label: t("ad.q.drafts"), note: Object.entries(q.drafts.by_doctype).filter(([, n]) => n > 0)
      .map(([dt, n]) => `${t(`ad.dt.${dt}`)} ${n}`).join(" · "),
    value: q.drafts.total, icon: Files, action: () => nav(draftRoute(q.drafts)),
  });
  const limited = !d.health || !d.fixes || Object.values(q).some(item => item == null);
  return (
    <section className="ca-panel ca-review">
      <header><h2>{t("ca.review")}</h2>
        <button className="ca-link" type="button" onClick={() => openView("ledger")}>{t("ca.ledger")} <ArrowUpRight size={16} aria-hidden /></button>
      </header>
      {issues.map(({ label, note, value, action, icon: Icon }) => (
        <button className="ca-issue" type="button" key={label} onClick={action}>
          <Icon size={18} strokeWidth={1.7} aria-hidden />
          <span><b>{label}</b><small>{note}</small></span>
          <strong>{value}</strong><ChevronRight size={16} aria-hidden />
        </button>
      ))}
      {limited ? <p className="ca-empty">{t("fin.limited")}</p> : !issues.length && <Empty label={t("ad.queuesClear")} />}
    </section>
  );
}

function Schedule({ items, cur, onOpen }: { items: Payload["calendar"]; cur: string; onOpen: () => void }) {
  const nav = useNavigate();
  const filings = items.filter(f => f.kind !== "readiness");
  return (
    <section className="ca-panel ca-calendar">
      <header><h2>{t("ca.filings")}</h2>
        <button type="button" className="ca-link" onClick={onOpen}>{t("ca.viewTax")} <ArrowUpRight size={16} aria-hidden /></button>
      </header>
      {!filings.length && <Empty label={t("od.noDeadlines")} />}
      {filings.map(f => {
        if (f.kind === "ubo") return (
          <button className="ca-deadline" key={f.name} type="button" onClick={() => nav(`/ubo/${encodeURIComponent(f.name)}`)}>
            <span><b>{t("ad.ubo")}</b><small>{f.last_reviewed ? fill(t("ca.reviewed"), { d: date(f.last_reviewed) }) : t("ad.ubo.never")}</small></span>
            <small className={f.status === "Overdue" ? "ca-late" : ""}>{tStatus(f.status)}</small>
          </button>
        );
        const path = f.kind === "ct" ? "/ct-filings/" : "/vat-201/";
        return (
          <button className="ca-deadline" key={f.name} type="button" onClick={() => nav(path + encodeURIComponent(f.name))}>
            <span><b>{f.kind === "ct" ? t("od.k.ct") : t("od.k.vat")}</b>
              <small>{date(f.due_date)}{f.draft_status ? " · " + tStatus(f.draft_status) : ""}</small>
            </span>
            <span><b>{amt(f.currency || cur, f.amount)}</b>
              <small className={f.days != null && f.days < 0 ? "ca-late" : ""}>{daysText(f.days)}</small>
            </span>
          </button>
        );
      })}
    </section>
  );
}

/* ── Month-end close ─────────────────────────────────────────────────── */

function stepText(s: Step, cur: string): { title: string; sub: string } {
  const title = t(`ad.c.${s.key}`);
  if (s.na) return { title, sub: t(`ad.c.${s.key}.na`) };
  switch (s.key) {
    case "bank": return { title, sub: s.ok ? t("ad.c.bank.ok") : fill(t("ad.c.bank.todo"), { n: s.n ?? 0, a: s.accounts ?? 0 }) };
    case "drafts": return { title, sub: s.ok ? t("ad.c.drafts.ok") : fill(t("ad.c.drafts.todo"), { n: s.n ?? 0 }) };
    case "payments": return { title, sub: s.ok ? t("ad.c.payments.ok") : fill(t("ad.c.payments.todo"), { n: s.n ?? 0, v: amt(cur, s.amount ?? 0) }) };
    case "depreciation": return { title, sub: s.ok ? t("ad.c.depreciation.ok") : fill(t("ad.c.depreciation.todo"), { n: s.n ?? 0, v: amt(cur, s.amount ?? 0) }) };
    case "stock": return { title, sub: s.ok ? t("ad.c.stock.ok") : fill(t("ad.c.stock.todo"), { v: amt(cur, s.diff ?? 0) }) };
    case "vat": return { title, sub: s.ok ? fill(t("ad.c.vat.ok"), { s: s.status ?? "" }) : t("ad.c.vat.todo") };
    case "suspense": return { title, sub: s.ok ? t("ad.c.suspense.ok") : fill(t("ad.c.suspense.todo"), { v: amt(cur, s.amount ?? 0) }) };
    case "lock": return {
      title,
      sub: s.ok ? fill(t("ad.c.lock.ok"), { d: date(s.frozen_till) }) : s.ready ? t("ad.c.lock.ready") : t("ad.c.lock.todo"),
    };
  }
}

function CloseCard({ d, cur, picker, openView }: OverviewProps & { picker: ReactNode }) {
  const nav = useNavigate();
  const openBankRec = useOpenBankRec();
  const writer = canWrite(useSession());
  const c = d.close;
  const action = (s: Step): { label: string; go: () => void } | null => {
    if (s.ok) return null;
    switch (s.key) {
      case "bank": return { label: t("ad.a.reconcile"), go: openBankRec };
      case "drafts": return { label: t("ad.a.review"), go: () => nav(draftRoute(d.queues.drafts)) };
      case "payments": return { label: t("ad.a.allocate"), go: () => openView("bank", "ad-unalloc") };
      case "vat": return { label: t("ca.selectReturnPeriod"), go: () => nav("/vat-201/new") };
      case "suspense": return { label: t("ad.a.open"), go: () => nav("/accounts") };
      case "lock": return s.ready ? { label: t("ad.a.lockBooks"), go: () => nav("/company") } : null;
      default: return null;
    }
  };
  const m = d.months.find(x => x.key === d.month) ?? d.months[d.months.length - 1];
  const left = daysBetween(d.today, m.end);
  const state = m.state === "locked" ? t("ca.closed") : m.state === "unlocked" ? t("ca.unlocked")
    : left === 0 ? t("fin.monthEndsToday") : fill(t("ad.m.open"), { n: left });
  const renderStep = (s: Step) => {
    let { title, sub } = stepText(s, cur);
    if (!s.ok && s.key === "bank") {
      title = t("ca.bankStep");
      sub = fill(t(s.n === 1 ? "ca.oneLine" : "ca.bankLines"), { n: s.n ?? 0 });
    }
    if (!s.ok && s.key === "vat") {
      title = t("ca.vatStep");
      sub = t("ca.return");
    }
    if (!s.ok && s.key === "lock") {
      title = t("ca.lockStep");
      if (!s.ready) sub = t("ca.lockWait");
    }
    const a = writer ? action(s) : null;
    const Mark = s.ok ? CheckCircle2 : s.key === "lock" ? LockKeyhole : CircleDashed;
    const content = <>
      <Mark size={17} aria-hidden />
      <span><b>{title}</b><small>{sub}</small></span>
      {a && <><span className="sr">{a.label}</span><ArrowUpRight size={17} aria-hidden /></>}
    </>;
    return a ? <button type="button" className="ad-step" key={s.key} onClick={a.go}>{content}</button>
      : <div className="ad-step" key={s.key}>{content}</div>;
  };
  return (
    <section className="ca-close ca-panel" id="fin-close">
      <header><h2>{t("fin.close")}</h2>{picker}</header>
      <div className="ca-progress">
        <div className="ca-dial" role="progressbar" aria-label={t("fin.close")}
          aria-valuemin={0} aria-valuenow={c.done} aria-valuemax={c.total}>
          <svg viewBox="0 0 100 100" aria-hidden>
            {c.steps.map((step, i) => (
              <circle key={step.key} cx="50" cy="50" r="44" fill="none" strokeWidth="7"
                pathLength={c.total} strokeDasharray={`0.935 ${c.total}`}
                transform={`rotate(${-90 + 360 * (i + 0.0325) / c.total} 50 50)`}
                stroke={i < c.done ? "var(--fin-mint)" : "var(--fin-divider)"} />
            ))}
          </svg>
          <span dir="ltr"><b>{c.done}</b> / {c.total}</span>
        </div>
        <span><strong>{c.done === c.total ? t("ad.close.done") : fill(t(c.total - c.done === 1 ? "ca.oneStep" : "ca.remaining"), { n: c.total - c.done })}</strong>
          <small>{state}</small>
        </span>
      </div>
      {c.steps.filter(s => !s.ok).map(renderStep)}
      {c.done > 0 && <details>
        <summary>{t("ca.steps")} ({c.done}) <ChevronDown aria-hidden size={16} /></summary>
        {c.steps.filter(s => s.ok).map(renderStep)}
      </details>}
    </section>
  );
}

/* ── VAT 201 ─────────────────────────────────────────────────────────── */

function VatCard({ d, cur, picker }: { d: Payload; cur: string; picker: ReactNode }) {
  const nav = useNavigate();
  const writer = canWrite(useSession());
  const v = d.vat;
  if (!v) {
    return <Card title={t("ad.vat")}><p className="od-note">{t("od.noAccess")}</p></Card>;
  }
  if (!v.log) {
    return (
      <Card title={t("ad.vat")} hint={picker}>
        <div className="ad-vat-empty">
          <p>{t("ad.vat.none")}</p>
          {writer && <button type="button" className="ad-step-action" onClick={() => nav("/vat-201/new")}>{t("ca.selectReturnPeriod")}</button>}
        </div>
      </Card>
    );
  }
  const log = v.log;
  const returnCurrency = v.currency || cur;
  // Boxes 1a–1g are the emirates; 12–14 repeat 8 and 11 and end in the payable line below.
  const isEmirate = (box: string) => /^1[a-g]$/.test(box);
  const boxes = (v.boxes ?? []).filter((b) => {
    if (isEmirate(b.box)) return b.amount || b.vat;
    if (["2", "6", "7", "10"].includes(b.box)) return b.amount || b.vat;
    return ["3", "4", "5", "8", "9", "11"].includes(b.box);
  });
  const emirateRows = boxes.filter((b) => isEmirate(b.box));
  const net = v.net ?? 0;
  const ledger = v.ledger;
  const status = log.filed ? "p-done" : log.status === "Reviewed" ? "p-open" : "p-draft";

  return (
    <section className="card">
      <div className="chead">
        <h2>{t("ad.vat")} · {date(log.period_start)} – {date(log.period_end)}</h2>
        {picker}
        <Pill cls={status}>{log.filed ? t("ad.vat.filed") : log.status}</Pill>
      </div>
      <p className="od-cardsub ad-pad ad-pt">
        {log.in_progress ? t("ad.vat.inProgress") : log.filed ? t("ad.vat.isFiled") : t("ad.vat.toFile")}
      </p>
      <div className="ad-vat-foot">
        <div className="ad-vat-net">
          <b>{net === 0 ? t("ca.netVat") : net > 0 ? t("ad.vat.payable") : t("ad.vat.refundable")}</b>
          <span className="od-big2">{returnCurrency} {money(Math.abs(net))}</span>
        </div>
        {ledger ? (
          <p className={`ad-ledger ${ledger.accounts && Math.abs(ledger.diff) <= 0.5 ? "ok" : "warn"}`}>
            {ledger.accounts === 0
              ? t("ad.vat.noAccounts")
              : Math.abs(ledger.diff) <= 0.5
                ? fill(t("ad.vat.ledgerOk"), { v: amt(returnCurrency, ledger.net) })
                : fill(t("ad.vat.ledgerDiff"), { v: amt(returnCurrency, ledger.net), d: amt(returnCurrency, ledger.diff) })}
          </p>
        ) : <p className="od-note">{t("ca.vatComparisonUnavailable")}</p>}
        <p className="od-note">
          {log.due_date ? `${t("ad.vat.due")} ${date(log.due_date)}${log.filed ? "" : ` · ${daysText(log.days)}`}` : ""}
        </p>
        <button type="button" className="btn quiet sm od-start" onClick={() => nav(`/vat-201/${encodeURIComponent(log.name)}`)}>{t("ad.vat.open")}</button>
      </div>
      <details className="fin-secondary ad-vat-boxes">
        <summary>{t("ca.vatBoxes")}</summary>
      <div className="ad-tbl ad-tbl-vat" role="table" aria-label={t("ad.vat")}>
        <div className="tr" role="row">
          <span className="th" role="columnheader">{t("ad.vat.box")}</span>
          <span className="th" role="columnheader">{fill(t("ad.vat.amount"), { c: returnCurrency })}</span>
          <span className="th" role="columnheader">{fill(t("ad.vat.vat"), { c: returnCurrency })}</span>
        </div>
        {emirateRows.length === 0 && (
          <div className="tr zero" role="row">
            <span className="td" role="cell">1 · {t("ad.vat.standard")}</span>
            <span className="td" role="cell">0.00</span>
            <span className="td" role="cell">0.00</span>
          </div>
        )}
        {boxes.map((b) => {
          const label = isEmirate(b.box) ? `${b.box} · ${(b.legend ?? "").replace(/^Standard rated supplies in /, "")}` : `${b.box} · ${t(`ad.vat.b${b.box}`)}`;
          const zero = !b.amount && !b.vat;
          return (
            <div key={b.box} className={`tr${b.subtotal ? " tot" : ""}${zero && !b.subtotal ? " zero" : ""}`} role="row">
              <span className="td" role="cell" title={b.legend}>{label}</span>
              <span className="td" role="cell">{b.subtotal && !b.amount ? "" : money(b.amount)}</span>
              <span className="td" role="cell">{["4", "5"].includes(b.box) ? "—" : money(b.vat)}</span>
            </div>
          );
        })}
      </div>
      </details>
    </section>
  );
}

/* ── Ledger health ───────────────────────────────────────────────────── */

function healthText(h: Health, cur: string): string {
  switch (h.key) {
    case "trial_balance": return h.ok ? fill(t("ad.h.tb.ok"), { v: amt(cur, h.amount ?? 0) }) : fill(t("ad.h.tb.bad"), { v: amt(cur, h.diff ?? 0) });
    case "suspense": return h.na ? t("ad.h.suspense.na") : h.ok ? t("ad.h.zero") : fill(t("ad.h.suspense.bad"), { v: amt(cur, h.amount ?? 0), n: h.n ?? 0 });
    case "receivable":
    case "payable":
    case "stock": return h.ok ? t("ad.h.diffZero") : fill(t("ad.h.diff"), { v: amt(cur, h.diff ?? 0) });
    case "after_filing": return h.ok ? t("ad.h.none") : fill(t("ad.h.after.bad"), { n: h.n ?? 0 });
    case "bad_accounts": return h.ok ? t("ad.h.none") : fill(t("ad.h.bad.bad"), { n: h.n ?? 0 });
    case "round_off": return fill(h.ok ? t("ad.h.ro.ok") : t("ad.h.ro.bad"), { v: amt(cur, h.amount ?? 0), l: money(h.limit ?? 0) });
  }
}

function HealthCard({ health, cur, today }: { health: Health[] | null; cur: string; today: string }) {
  const nav = useNavigate();
  if (!health) return <Card title={t("ad.health")}><p className="od-note">{t("od.noAccess")}</p></Card>;
  const bad = health.filter((h) => !h.ok && !h.na).length;
  const renderCheck = (h: Health) => (
    <div key={h.key} className="ad-hrow">
      <span className={`ad-hdot ${h.na ? "" : h.ok ? "ok" : "bad"}`} aria-hidden="true" />
      <span className="ad-step-t">
        <b>{t(`ad.h.${h.key}`)}</b>
        <span className={h.ok || h.na ? "" : "od-bad"}>{healthText(h, cur)}</span>
        {h.items && h.items.length < (h.n ?? 0) && <span>{fill(t("ca.sample"), { n: h.items.length, total: h.n! })}</span>}
        {h.key === "after_filing" && !h.ok && (h.items ?? []).map((it) => {
          const r = docRoute(it.doctype, it.name);
          return r
            ? <button key={it.name} type="button" className="ad-link mono" onClick={() => nav(r)}>{it.name} · {date(it.posting_date)}</button>
            : <span key={it.name} className="mono">{it.name} · {date(it.posting_date)}</span>;
        })}
      </span>
    </div>
  );

  return (
    <section className="card" id="fin-health" tabIndex={-1}>
      <div className="chead">
        <div><h2>{t("ad.health")}</h2><span className="hint">{date(today)}</span></div>
        <Pill cls={bad ? "p-overdue" : "p-done"}>{bad ? fill(t("ad.h.toFix"), { n: bad }) : t("ad.h.allClear")}</Pill>
      </div>
      {health.filter(h => !h.ok && !h.na).map(renderCheck)}
      {health.some(h => h.ok || h.na) && <details className="fin-secondary">
        <summary>{t("fin.reviewedChecks")}</summary>
        {health.filter(h => h.ok || h.na).map(renderCheck)}
      </details>}
    </section>
  );
}

/* ── Bank reconciliation ─────────────────────────────────────────────── */

function BankCard({ banks, cur }: { banks: Payload["banks"]; cur: string }) {
  const nav = useNavigate();
  const openBankRec = useOpenBankRec();
  if (!banks) {
    return (
      <section className="card" id="ad-bank" tabIndex={-1}>
        <div className="chead"><h2>{t("ad.bank")}</h2></div>
        <div className="cbody"><p className="od-note">{t("od.noAccess")}</p></div>
      </section>
    );
  }
  if (banks.length === 0) {
    return (
      <section className="card" id="ad-bank" tabIndex={-1}>
        <div className="chead"><h2>{t("ad.bank")}</h2></div>
        <Empty label={t("ad.bank.none")} />
      </section>
    );
  }

  /* Show matching work first, falling back to the book balances when clear. */
  const needsWork = banks.filter((b) => (b.unreconciled ?? 0) > 0 || (b.unreconciled_amount ?? 0) > 0);
  const clearN = banks.filter(b => b.bank_account && b.unreconciled === 0).length;
  const coverageLimited = banks.some(b => b.bank_account && b.unreconciled == null);

  return (
    <section className="card" id="ad-bank" tabIndex={-1}>
      <div className="chead">
        <h2>{t("ad.bank")}</h2>
        <button type="button" className="btn quiet sm" onClick={openBankRec}>
          {needsWork.length ? t("ad.a.reconcile") : t("ad.a.view")}
        </button>
      </div>
      {needsWork.length === 0 ? (
        <div className="cbody">
          <p className="od-note">{coverageLimited || clearN === 0 ? t("ca.bankCoverage") : fill(t("ad.bank.allClear"), { n: clearN })}</p>
          <div className="ad-bank-sum">
            {banks.map((b) => (
              <div key={b.account}>
                <span className="ad-ellip">{b.label}</span>
                <b className="num">{b.currency && b.currency !== cur ? `${b.currency} ` : ""}{money(b.balance)}</b>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="ad-scroll">
          <div className="ad-tbl ad-tbl-bank-lite" role="table" aria-label={t("ad.bank")}>
            <div className="tr" role="row">
              <span className="th" role="columnheader">{t("ad.bank.account")}</span>
              <span className="th" role="columnheader">{t("ad.bank.book")}</span>
              <span className="th" role="columnheader">{t("ad.bank.lines")}</span>
              <span className="th" role="columnheader">{t("ad.bank.openAmt")}</span>
              <span className="th" role="columnheader"><span className="sr">{t("ad.action")}</span></span>
            </div>
            {needsWork.map((b) => {
              const open = b.unreconciled ?? 0;
              return (
                <div key={b.account} className="tr" role="row">
                  <span className="td" role="cell">
                    <b className="ad-ellip">{b.label}</b>
                    {b.last_statement && <small className="ad-statement-date">{t("ca.latestStatement")} {date(b.last_statement)}</small>}
                  </span>
                  <span className="td" role="cell" data-col={t("ad.bank.book")}>{b.currency && b.currency !== cur ? `${b.currency} ` : ""}{money(b.balance)}</span>
                  <span className={`td ${open ? "od-bad" : ""}`} role="cell" data-col={t("ad.bank.lines")}>{open || "—"}</span>
                  <span className={`td ${b.unreconciled_amount ? "od-bad" : ""}`} role="cell" data-col={t("ad.bank.openAmt")}>
                    {b.unreconciled_amount == null ? "—" : amt(b.currency || cur, b.unreconciled_amount)}
                  </span>
                  <span className="td" role="cell">
                    <button type="button" className="btn ghost sm" onClick={() => nav(`/bank-reconciliation?${new URLSearchParams({ bank: b.bank_account ?? "" })}`)}>{t("ad.a.reconcile")}</button>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {clearN > 0 && needsWork.length > 0 ? (
        <p className="od-note ad-pad ad-pb">{fill(t("ad.bank.othersClear"), { n: clearN })}</p>
      ) : null}
    </section>
  );
}

/* ── Unallocated payments ────────────────────────────────────────────── */

function UnallocCard({ data, cur }: { data: Payload["unallocated"]; cur: string }) {
  const nav = useNavigate();
  return (
    <section className="card" id="ad-unalloc" tabIndex={-1}>
      <div className="chead">
        <h2>{t("ad.unalloc")}</h2>
        <button type="button" className="btn quiet sm" onClick={() => nav("/payments")}>{t("dash.viewAll")}</button>
      </div>
      {!data ? <div className="cbody"><p className="od-note">{t("od.noAccess")}</p></div>
        : data.count === 0 ? <Empty label={t("ad.unalloc.none")} />
        : (
          <>
            <p className="od-cardsub ad-pad ad-pt">
              {fill(t("ad.unalloc.sub"), { n: data.count, v: amt(cur, data.amount), d: data.oldest_days ?? 0 })}
            </p>
            {data.rows.map((r) => (
              <button type="button" key={r.name} className="ad-li" onClick={() => nav(`/payments/${encodeURIComponent(r.name)}`)}>
                <Pill cls={r.type === "Receive" ? "p-open" : "p-flat"}>{r.type === "Receive" ? t("ad.received") : t("ad.paid")}</Pill>
                <span className="ad-li-t">
                  <b className="ad-ellip">{r.party_name}</b>
                  <span className="od-muted">
                    <span className="mono">{r.name}</span> · {date(r.date)}
                    {r.reference ? ` · ${t("ad.ref")} ${r.reference}` : ""}
                    {" · "}{r.open_docs
                      ? fill(t(r.party_type === "Customer" ? "ad.openInv" : "ad.openBills"), { n: r.open_docs })
                      : t(r.party_type === "Customer" ? "ad.advance" : "ad.advancePaid")}
                  </span>
                </span>
                <span className="ad-li-a">{amt(cur, r.amount)}</span>
              </button>
            ))}
            {data.count > data.rows.length && <p className="od-note ad-pad ad-pb">{fill(t("ad.more"), { n: data.count - data.rows.length })}</p>}
          </>
        )}
    </section>
  );
}

/* ── Data to fix ─────────────────────────────────────────────────────── */

function FixesCard({ data, cur }: { data: Payload["fixes"]; cur: string }) {
  const nav = useNavigate();
  const renderCheck = (c: NonNullable<Payload["fixes"]>["checks"][number]) => {
    const names = c.names.shown.join(", ") + (c.names.more ? ` +${c.names.more}` : "");
    return (
      <div key={c.key} id={`fin-fix-${c.key}`} tabIndex={-1} className="ad-li static">
        <span className={`ad-badge ${c.count === 0 ? "ok" : c.severity}`}>{c.count}</span>
        <span className="ad-li-t">
          <b>{t(`ad.f.${c.key}`)}</b>
          <span className="od-muted">
            {c.count === 0 ? t("ad.f.clear") : [
              c.key === "supplier_trn" && c.amount ? fill(t("ad.f.blocked"), { v: amt(cur, c.amount) }) : t(`ad.f.${c.key}.why`),
              names,
            ].filter(Boolean).join(" · ")}
          </span>
        </span>
        {c.count > 0 && <button type="button" className="ad-step-action" onClick={() => nav(c.route)}>{t(`ad.f.${c.key}.go`)}</button>}
      </div>
    );
  };
  return (
    <section className="card" id="ad-fixes" tabIndex={-1}>
      <div className="chead">
        <h2>{t("ad.fixes")}</h2>
        {data && <span className="hint">{fill(t("ad.fixes.since"), { d: date(data.since) })}</span>}
      </div>
      {!data ? <div className="cbody"><p className="od-note">{t("od.noAccess")}</p></div>
        : (
          <>
            {data.count === 0 && <p className="od-note ad-pad ad-pt">{t("ad.fixes.clean")}</p>}
            {data.checks.filter(c => c.count > 0).map(renderCheck)}
            {data.checks.some(c => c.count === 0) && (
              <details className="fin-secondary">
                <summary>{t("fin.reviewedChecks")}</summary>
                {data.checks.filter(c => c.count === 0).map(renderCheck)}
              </details>
            )}
          </>
        )}
    </section>
  );
}

/* ── Ageing by party ─────────────────────────────────────────────────── */

function PartyAgeCard({ title, col, data, base, link, to }: {
  title: string; col: string; data: PartyAgeing | null; base: string; link: string; to: string;
}) {
  const nav = useNavigate();
  const cell = (v: number, i: number) => (
    <span key={i} className={`td${!v ? " od-muted" : i >= 3 ? " od-bad" : ""}`} role="cell" data-col={t(`ad.age.${i}`)}>{v ? money(v) : "—"}</span>
  );
  return (
    <section className="card">
      <div className="chead">
        <h2>{title}</h2>
        <button type="button" className="btn quiet sm" onClick={() => nav(to)}>{link}</button>
      </div>
      {!data ? <div className="cbody"><p className="od-note">{t("fin.ageUnavailable")}</p></div>
        : data.parties === 0 ? <Empty label={t("ad.age.none")} />
        : (
          <>
            <div className="ad-scroll">
              <div className="ad-tbl ad-tbl-age" role="table" aria-label={title}>
                <div className="tr" role="row">
                  <span className="th" role="columnheader">{col}</span>
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span key={i} className="th" role="columnheader"><span className="sw" style={{ background: AGE[i] }} />{t(`ad.age.${i}`)}</span>
                  ))}
                  <span className="th" role="columnheader">{t("ad.total")}</span>
                </div>
                {data.rows.map((r) => (
                  // A row can't be a <button> (role="row" would strip its button semantics):
                  // the row takes mouse clicks, the party name is the keyboard/AT control.
                  <div key={r.party} className="tr ad-rowbtn" role="row" onClick={() => nav(`${base}/${encodeURIComponent(r.party)}`)}>
                    <span className="td ad-ellip" role="cell" title={r.label}>
                      <button type="button" className="ad-rowlink ad-ellip">{r.label}</button>
                    </span>
                    {r.buckets.map(cell)}
                    <span className="td b" role="cell" data-col={t("ad.total")}>{money(r.total)}</span>
                  </div>
                ))}
                {data.others && (
                  <div className="tr" role="row">
                    <span className="td" role="cell">{fill(t("ad.age.others"), { n: data.others.count })}</span>
                    {data.others.buckets.map(cell)}
                    <span className="td b" role="cell" data-col={t("ad.total")}>{money(data.others.total)}</span>
                  </div>
                )}
                <div className="tr tot" role="row">
                  <span className="td" role="cell">{t("ad.total")}</span>
                  {data.total.buckets.map((v, i) => <span key={i} className={`td${v && i >= 3 ? " od-bad" : ""}`} role="cell" data-col={t(`ad.age.${i}`)}>{v ? money(v) : "—"}</span>)}
                  <span className="td" role="cell">{money(data.total.total)}</span>
                </div>
              </div>
            </div>
          </>
        )}
    </section>
  );
}

/* ── E-invoicing ─────────────────────────────────────────────────────── */

function EInvoiceCard({ data, onChange }: { data: Payload["einvoice"]; onChange: () => void }) {
  const nav = useNavigate();
  const session = useSession();
  const retry = useFrappePostCall(METHOD.generateEInvoice);
  const counts: { key: "accepted" | "pending" | "rejected" | "failed"; cls: string }[] = [
    { key: "accepted", cls: "ok" }, { key: "pending", cls: "info" }, { key: "rejected", cls: "bad" }, { key: "failed", cls: "warn" },
  ];
  return (
    <section className="card" id="ad-einv" tabIndex={-1}>
      <div className="chead">
        <h2>{t("ad.einv")}</h2>
        <button type="button" className="btn quiet sm" onClick={() => nav("/e-invoice-log")}>{t("ad.einv.log")}</button>
      </div>
      {!data ? <div className="cbody"><p className="od-note">{t("od.noAccess")}</p></div> : (
        <>
          <div className="ad-einv-counts">
            {counts.map((c) => (
              <div key={c.key}>
                <span className="od-muted"><span className={`ad-hdot ${c.cls}`} aria-hidden="true" />{t(`ad.einv.${c.key}`)}</span>
                <b>{data[c.key]}</b>
              </div>
            ))}
          </div>
          {retry.error && <p className="od-bad ad-pad">{readableError(retry.error)}</p>}
          {data.issues.length === 0 ? <Empty label={t("ad.einv.none")} /> : data.issues.map((e) => {
            const r = docRoute(e.doctype, e.name);
            return (
              <div key={e.log} className="ad-li static">
                <Pill cls={e.status === "Rejected" ? "p-overdue" : "p-warn"}>{t(`ad.einv.${e.status.toLowerCase()}1`)}</Pill>
                <span className="ad-li-t">
                  <b className="mono">{e.name}</b>
                  {e.error && <span className="od-muted ad-clamp">{e.error}</span>}
                  <span className="ad-fix">
                    {e.status === "Rejected" ? t("ad.einv.fixRejected") : e.auto_retry ? fill(t("ad.einv.fixAuto"), { n: e.retries }) : t("ad.einv.fixManual")}
                  </span>
                </span>
                {e.status === "Failed" && e.doctype === DT.salesInvoice && canWrite(session)
                  ? <button type="button" className="btn ghost sm" disabled={retry.loading}
                      onClick={() => void retry.call({ docname: e.name, doctype: e.doctype }).then(onChange).catch(() => undefined)}>
                      {t("ad.a.retry")}
                    </button>
                  : r && <button type="button" className="btn ghost sm" onClick={() => nav(r)}>{t("ad.a.open")}</button>}
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}

/* ── Compliance calendar ─────────────────────────────────────────────────── */

function CalendarCard({ items, cur }: { items: Payload["calendar"]; cur: string }) {
  const nav = useNavigate();
  return (
    <Card title={t("ad.calendar")} bodyClass="od-cmp ad-cal">
      {items.length === 0 && <div className="od-cmp-i"><p className="od-note">{t("od.noDeadlines")}</p></div>}
      {items.map((f) => {
        if (f.kind === "vat" || f.kind === "ct") {
          return (
            <button key={f.name} type="button" className="od-cmp-i"
              onClick={() => nav(f.kind === "ct" ? `/ct-filings/${encodeURIComponent(f.name)}` : `/vat-201/${encodeURIComponent(f.name)}`)}>
              <Pill cls={duePill(f.days)}>{daysText(f.days)}</Pill>
              <b>{f.kind === "ct" ? t("od.k.ct") : t("od.k.vat")}</b>
              <span className="od-muted">{f.period_start && f.period_end ? `${date(f.period_start)} – ${date(f.period_end)}` : f.name}</span>
              <span className="num">
                {f.kind === "vat" && f.amount < 0 ? `${t("od.vatRefund")} ${amt(f.currency || cur, -f.amount)}` : amt(f.currency || cur, f.amount)}
              </span>
              {f.draft_status && <span className="od-muted">{f.draft_status}</span>}
            </button>
          );
        }
        if (f.kind === "ubo") {
          return (
            <button key={f.name} type="button" className="od-cmp-i" onClick={() => nav(`/ubo/${encodeURIComponent(f.name)}`)}>
              <Pill cls={f.status === "Compliant" ? "p-done" : f.status === "Overdue" ? "p-overdue" : "p-warn"}>{tStatus(f.status)}</Pill>
              <b>{t("ad.ubo")}</b>
              <span className="od-muted">{f.last_reviewed ? fill(t("ad.ubo.reviewed"), { d: date(f.last_reviewed) }) : t("ad.ubo.never")}</span>
              <span>{fill(t("ad.ubo.owners"), { n: f.owners })}</span>
              <span className="od-muted">{t("ad.ubo.rule")}</span>
            </button>
          );
        }
        if (f.kind !== "readiness") return null;
        return (
          <button key="readiness" type="button" className="od-cmp-i" onClick={() => nav("/tax-settings")}>
            <Pill cls={f.done === f.total ? "p-done" : "p-warn"}>{f.done} / {f.total}</Pill>
            <b>{t("od.readiness")}</b>
            <span className="od-muted">{f.done === f.total ? t("od.readyAll") : fill(t("od.readyMissing"), { n: f.total - f.done })}</span>
            {f.missing.length > 0 && <span className="od-muted">{f.missing.join(" · ")}</span>}
          </button>
        );
      })}
    </Card>
  );
}
