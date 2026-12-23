import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
  X,
} from "lucide-react";
import { ErrorBox, Loading } from "../../components/ui";
import { METHOD } from "../../lib/frappe";
import { getLang, getLocale } from "../../lib/i18n";
import { useDoc } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { operations as types } from "../../lib/operations";
import "./manager.css";

const icons = { sales: Truck, buy: ShoppingBag, stock: Package };
type Row = {
  doctype: keyof typeof types;
  name: string;
  creation: string;
  modified: string;
  actions: string[];
  previous_remarks?: string;
  total_incoming_value?: number;
  total_outgoing_value?: number;
  grand_total?: number;
  currency?: string;
  customer_name?: string;
  supplier_name?: string;
  party_name?: string;
  stock_entry_type?: string;
  purpose?: string;
  material_request_type?: string;
  schedule_date?: string;
  delivery_date?: string;
  valid_till?: string;
};
type Item = {
  name: string;
  item_name?: string;
  item_code: string;
  qty: number;
  uom?: string;
  amount?: number;
  warehouse?: string;
  t_warehouse?: string;
  s_warehouse?: string;
};
type Detail = Row & {
  company: string;
  docstatus: number;
  owner: string;
  items?: Item[];
  locations?: Item[];
  suppliers?: { supplier: string }[];
  remarks?: string;
  net_total?: number;
  total_taxes_and_charges?: number;
  transaction_date?: string;
  posting_date?: string;
};
const tr = (en: string, ar: string) => (getLang() === "ar" ? ar : en);
const title = (r: Row) => tr(r.doctype, types[r.doctype][2]);
const party = (r: Row) =>
  r.customer_name ||
  r.supplier_name ||
  r.party_name ||
  r.stock_entry_type ||
  r.purpose ||
  r.material_request_type;
const date = (v: string) =>
  new Date(v.slice(0, 10) + "T12:00:00").toLocaleDateString(getLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const money = (value: number, currency: string) =>
  new Intl.NumberFormat(getLocale(), { style: "currency", currency, currencyDisplay: "code" }).format(value);
const id = (r: Row) => r.doctype + "/" + r.name;

export default function ManagerDashboard() {
  const { user, company } = useSession();
  if (!company)
    return (
      <p role="alert">
        {tr("Ask your owner to check your company assignment.", "اطلب من المالك التحقق من تعيين شركتك.")}
      </p>
    );
  return <Queue key={user + company} company={company} user={user} />;
}

function Queue({ company, user }: { company: string; user: string }) {
  const { currency } = useSession();
  const queue = useFrappeGetCall<{ message: Row[] }>(
    METHOD.managerQueue,
    { company },
    "manager-queue-" + user + "-" + company,
    { refreshInterval: 60000 }
  );
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [selected, select] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState<string[]>([]);
  const [limit, setLimit] = useState(30);
  const rows = (queue.data?.message ?? []).filter((r) => !completed.includes(id(r) + r.modified));
  const found = rows.filter((r) =>
    [r.name, title(r), party(r), r.doctype].join(" ").toLowerCase().includes(query.trim().toLowerCase())
  );
  const shown = found.filter((r) => group === "all" || types[r.doctype][0] === group);
  const current = shown.find((r) => id(r) === selected) ?? shown[0];
  const groups = [
    ["all", tr("All", "الكل")],
    ["sales", tr("Sales", "المبيعات")],
    ["buy", tr("Purchasing", "المشتريات")],
    ["stock", tr("Stock", "المخزون")],
  ];
  const reset = () => {
    select("");
    setLimit(30);
    setNotice("");
  };
  const refresh = () => {
    void queue.mutate();
  };
  const open = !!selected && current && selected === id(current);
  return (
    <section className={"mq" + (open ? " mq-open" : "")}>
      <header className="mq-head">
        <div>
          <h1>{tr("Approvals", "الموافقات")}</h1>
          <p>{company}</p>
        </div>
        <button className="btn ghost" disabled={busy || queue.isValidating} onClick={refresh}>
          <RefreshCw size={16} />
          {tr("Refresh", "تحديث")}
        </button>
      </header>
      {notice && (
        <div role="status" className="mq-notice">
          <Check size={17} />
          {notice}
        </div>
      )}
      {queue.error ? (
        <ErrorBox error={queue.error} onRetry={refresh} />
      ) : !queue.data ? (
        <Loading />
      ) : !rows.length ? (
        <div className="mq-empty">
          <Inbox />
          <h2>{tr("No pending approvals", "لا توجد موافقات معلقة")}</h2>
        </div>
      ) : (
        <div className="mq-layout">
          <div className="mq-inbox">
            <div className="mq-top">
              <h2>
                {tr("Pending review", "بانتظار المراجعة")} <span>{rows.length}</span>
              </h2>
              <small>{tr("Oldest first", "الأقدم أولاً")}</small>
            </div>
            <div className="mq-search">
              <Search size={17} />
              <input
                type="search"
                disabled={busy}
                aria-label={tr("Search approvals", "بحث في الموافقات")}
                placeholder={tr("Search drafts or parties", "بحث بالمستند أو الرقم أو الطرف")}
                value={query}
                onChange={(e) => {
                  reset();
                  setQuery(e.target.value);
                }}
              />
            </div>
            <div className="mq-tabs">
              {groups.map(([key, label]) => (
                <button
                  key={key}
                  disabled={busy}
                  aria-pressed={group === key}
                  onClick={() => {
                    reset();
                    setGroup(key);
                  }}
                >
                  {label}{" "}
                  <span>
                    {key === "all" ? found.length : found.filter((r) => types[r.doctype][0] === key).length}
                  </span>
                </button>
              ))}
            </div>
            <div className="mq-list">
              {shown.slice(0, limit).map((r) => {
                const category = types[r.doctype][0],
                  Icon = icons[category];
                return (
                  <button
                    type="button"
                    key={id(r)}
                    disabled={busy}
                    className="mq-row"
                    aria-current={r === current}
                    onClick={() => {
                      select(id(r));
                      setNotice("");
                      requestAnimationFrame(() => {
                        const back = document.querySelector<HTMLButtonElement>(".mq-back");
                        if (back?.offsetWidth) {
                          back.focus();
                          back.scrollIntoView({ block: "center" });
                        }
                      });
                    }}
                  >
                    <span className={"mq-icon mq-" + category}>
                      <Icon size={18} />
                    </span>
                    <span className="mq-info">
                      <strong>
                        {title(r)}
                        {r.previous_remarks && (
                          <small className="mq-returned">{tr("Resubmitted", "أعيد الإرسال")}</small>
                        )}
                      </strong>
                      <span>{party(r) || r.name}</span>
                      <small>{party(r) ? r.name : date(r.creation)}</small>
                    </span>
                    <span className="mq-value">
                      {r.doctype === "Stock Entry" && currency && !!r.total_incoming_value && (
                        <strong>{money(r.total_incoming_value, currency)}</strong>
                      )}
                      {r.currency && r.grand_total != null && (
                        <strong>{money(r.grand_total, r.currency)}</strong>
                      )}
                      {party(r) && <small>{date(r.creation)}</small>}
                    </span>
                    <ChevronRight size={16} />
                  </button>
                );
              })}
              {!shown.length && (
                <div className="mq-empty">
                  <p>{tr("No matching drafts", "لا توجد مسودات مطابقة")}</p>
                  <button
                    className="btn ghost"
                    onClick={() => {
                      reset();
                      setQuery("");
                      setGroup("all");
                    }}
                  >
                    {tr("Clear filters", "مسح الفلاتر")}
                  </button>
                </div>
              )}
              {shown.length > limit && (
                <button className="btn ghost" onClick={() => setLimit(limit + 30)}>
                  {tr("Show more", "عرض المزيد")}
                </button>
              )}
            </div>
          </div>
          {current && (
            <Review
              key={id(current) + current.modified}
              row={current}
              company={company}
              user={user}
              back={() => {
                select("");
                requestAnimationFrame(() =>
                  document.querySelector<HTMLInputElement>(".mq-search input")?.focus()
                );
              }}
              refresh={refresh}
              busy={busy}
              setBusy={setBusy}
              done={(message) => {
                setCompleted((prev) => [...prev, id(current) + current.modified]);
                select("");
                setNotice(message);
                refresh();
              }}
            />
          )}
        </div>
      )}
    </section>
  );
}

type Props = {
  row: Row;
  company: string;
  user: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  back: () => void;
  refresh: () => void;
  done: (message: string) => void;
};
function Review({ row, company, user, busy, setBusy, back, refresh, done }: Props) {
  const detail = useDoc<Detail>(row.doctype, row.name, "approval-" + user + company + id(row) + row.modified);
  const decide = useFrappePostCall(METHOD.managerDecide);
  const [decision, setDecision] = useState<"Returned" | "Rejected" | null>(null);
  const [remarks, setRemarks] = useState("");
  const approve = useFrappePostCall<{ message: { docstatus: number } }>(METHOD.managerApprove);
  const lock = useRef(false);
  const [confirm, setConfirm] = useState("");
  const confirmation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if ((!confirm && !decision) || !confirmation.current) return;
    (confirmation.current.querySelector("textarea") ?? confirmation.current).focus({ preventScroll: true });
    confirmation.current.scrollIntoView({ block: decision ? "center" : "nearest" });
  }, [confirm, decision]);
  const [failure, setFailure] = useState<unknown>();
  const { currency } = useSession();
  const d = detail.data;
  const lines = d?.items ?? d?.locations ?? [];
  const due = row.delivery_date || row.schedule_date || row.valid_till;
  const stale = d && (d.docstatus !== 0 || d.company !== company || d.modified !== row.modified);
  async function send() {
    if (!d || stale || lock.current || (!confirm && !decision) || (decision && !remarks.trim())) return;
    lock.current = true;
    setBusy(true);
    setFailure(undefined);
    try {
      if (decision) {
        await decide.call({
          company,
          doctype: row.doctype,
          name: row.name,
          modified: row.modified,
          decision,
          remarks: remarks.trim(),
        });
        done(
          row.name +
            " · " +
            (decision === "Returned"
              ? tr("Sent back for corrections", "أُعيد للتصحيح")
              : tr("Rejected", "مرفوض")) +
            " · " +
            tr("Creator notified", "تم إشعار المنشئ")
        );
        return;
      }
      const response = await approve.call({
        company,
        doctype: row.doctype,
        name: row.name,
        modified: row.modified,
        action: confirm,
      });
      done(
        row.name +
          " · " +
          (response.message.docstatus === 1
            ? tr("Approved", "تمت الموافقة")
            : tr("Submitted for processing", "تم الإرسال للمعالجة"))
      );
    } catch (error) {
      setFailure(error);
      setConfirm("");
      refresh();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <article className="mq-review">
      <button className="btn ghost mq-back" disabled={busy} onClick={back}>
        <ChevronLeft size={16} />
        {tr("Back to approvals", "العودة إلى الموافقات")}
      </button>
      <div className="mq-title">
        <div>
          <small>{row.name}</small>
          <h2>{title(row)}</h2>
        </div>
        <span>{tr("Draft", "مسودة")}</span>
      </div>
      {detail.error ? (
        <ErrorBox error={detail.error} onRetry={() => void detail.mutate()} />
      ) : !d ? (
        <Loading />
      ) : stale ? (
        <div role="alert">
          {tr("This draft changed. Refresh before approving.", "تم تعديل المسودة. حدّث الصفحة قبل الموافقة.")}{" "}
          <button className="btn ghost" onClick={refresh}>
            {tr("Refresh", "تحديث")}
          </button>
        </div>
      ) : (
        <>
          <dl className="mq-facts">
            <div>
              <dt>{tr("Document date", "تاريخ المستند")}</dt>
              <dd>{date(d.transaction_date || d.posting_date || d.creation)}</dd>
            </div>
            {due && (
              <div>
                <dt>
                  {row.delivery_date
                    ? tr("Delivery", "التسليم")
                    : row.valid_till
                    ? tr("Valid until", "صالح حتى")
                    : tr("Required by", "مطلوب بتاريخ")}
                </dt>
                <dd>{date(due)}</dd>
              </div>
            )}
            {party(d) && (
              <div>
                <dt>
                  {d.customer_name || d.party_name
                    ? tr("Customer / party", "العميل / الطرف")
                    : d.supplier_name
                    ? tr("Supplier", "المورد")
                    : tr("Purpose", "الغرض")}
                </dt>
                <dd>{party(d)}</dd>
              </div>
            )}
            {!!d.suppliers?.length && (
              <div>
                <dt>{tr("Suppliers", "الموردون")}</dt>
                <dd>{d.suppliers.map((s) => s.supplier).join(", ")}</dd>
              </div>
            )}
            <div>
              <dt>{tr("Created by", "أنشأه")}</dt>
              <dd>{d.owner}</dd>
            </div>
          </dl>
          <div className="mq-lines">
            <h3>
              {tr("Items", "الأصناف")} ({lines.length})
            </h3>
            {lines.map((item) => (
              <div key={item.name}>
                <div>
                  <strong>{item.item_name || item.item_code}</strong>
                  <small>
                    {[
                      item.item_code,
                      item.warehouse || [item.s_warehouse, item.t_warehouse].filter(Boolean).join(" → "),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </div>
                <div>
                  <strong>
                    {item.qty} {item.uom}
                  </strong>
                  {item.amount != null && d.currency && <small>{money(item.amount, d.currency)}</small>}
                </div>
              </div>
            ))}
          </div>
          {d.currency && d.grand_total != null && (
            <dl className="mq-totals">
              {d.net_total != null && (
                <div>
                  <dt>{tr("Net total", "الصافي")}</dt>
                  <dd>{money(d.net_total, d.currency)}</dd>
                </div>
              )}
              {d.total_taxes_and_charges != null && (
                <div>
                  <dt>{tr("Taxes and charges", "الضرائب والرسوم")}</dt>
                  <dd>{money(d.total_taxes_and_charges, d.currency)}</dd>
                </div>
              )}
              <div>
                <dt>{tr("Grand total", "الإجمالي")}</dt>
                <dd>{money(d.grand_total, d.currency)}</dd>
              </div>
            </dl>
          )}
          {d.doctype === "Stock Entry" && currency && (
            <dl className="mq-totals">
              {!!d.total_outgoing_value && (
                <div>
                  <dt>{tr("Outgoing value", "القيمة الصادرة")}</dt>
                  <dd>{money(d.total_outgoing_value, currency)}</dd>
                </div>
              )}
              {!!d.total_incoming_value && (
                <div>
                  <dt>{tr("Incoming value", "القيمة الواردة")}</dt>
                  <dd>{money(d.total_incoming_value, currency)}</dd>
                </div>
              )}
            </dl>
          )}
          {row.previous_remarks && (
            <div className="mq-revision">
              <strong>{tr("Resubmitted · Previous remarks", "أعيد الإرسال · الملاحظات السابقة")}</strong>
              <p>{row.previous_remarks}</p>
            </div>
          )}
          {d.remarks && <p className="mq-note">{d.remarks}</p>}
          {failure != null && <ErrorBox error={failure} />}
          {decision ? (
            <form
              className="mq-feedback"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && !busy) setDecision(null);
              }}
            >
              <div ref={confirmation}>
                <label htmlFor="review-reason">
                  {decision === "Returned"
                    ? tr("What needs correcting?", "ما المطلوب تصحيحه؟")
                    : tr("Why are you rejecting this draft?", "ما سبب رفض المسودة؟")}
                </label>
                <p>
                  {tr(
                    "The creator will see your remarks and can resubmit after editing.",
                    "سيتمكن المنشئ من قراءة ملاحظاتك وإعادة الإرسال بعد التعديل."
                  )}
                </p>
                <textarea
                  id="review-reason"
                  value={remarks}
                  disabled={busy}
                  onChange={(e) => setRemarks(e.target.value)}
                  maxLength={1000}
                  required
                  rows={4}
                />
                <div className="mq-actions">
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={busy}
                    onClick={() => {
                      setDecision(null);
                      setRemarks("");
                      setFailure(undefined);
                    }}
                  >
                    {tr("Cancel", "إلغاء")}
                  </button>
                  <button className="btn" type="submit" disabled={busy || !remarks.trim()}>
                    {decision === "Returned"
                      ? tr("Send to creator", "إرسال إلى المنشئ")
                      : tr("Confirm rejection", "تأكيد الرفض")}
                  </button>
                </div>
              </div>
            </form>
          ) : confirm ? (
            <div
              className="mq-confirm"
              role="group"
              aria-labelledby="approval-question"
              ref={confirmation}
              tabIndex={-1}
              onKeyDown={(e) => {
                if (e.key === "Escape" && !busy) setConfirm("");
              }}
            >
              <p id="approval-question">
                {tr("Approve and submit", "الموافقة وإرسال")} <bdi>{row.name}</bdi>?
              </p>
              <div className="mq-actions">
                <button className="btn ghost" disabled={busy} onClick={() => setConfirm("")}>
                  <X size={16} />
                  {tr("Cancel", "إلغاء")}
                </button>
                <button className="btn primary" disabled={busy} onClick={() => void send()}>
                  {busy ? tr("Submitting…", "جارٍ الإرسال…") : tr("Confirm approval", "تأكيد الموافقة")}
                </button>
              </div>
            </div>
          ) : (
            <div className="mq-actions">
              <Link
                className="btn ghost"
                to={"/" + types[row.doctype][1] + "/" + encodeURIComponent(row.name)}
              >
                {tr("Full document", "المستند الكامل")}
                <ArrowUpRight size={16} />
              </Link>
              <button
                className="btn ghost"
                type="button"
                disabled={busy}
                onClick={() => setDecision("Returned")}
              >
                {tr("Send back", "إعادة للتصحيح")}
              </button>
              <button
                className="btn quiet mq-reject"
                type="button"
                disabled={busy}
                onClick={() => setDecision("Rejected")}
              >
                {tr("Reject", "رفض")}
              </button>
              {row.actions.map((action) => (
                <button
                  key={action}
                  className="btn primary"
                  disabled={!lines.length || busy}
                  onClick={() => setConfirm(action)}
                >
                  <Check size={17} />
                  {action === "Submit" ? tr("Approve", "موافقة") : action}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </article>
  );
}
