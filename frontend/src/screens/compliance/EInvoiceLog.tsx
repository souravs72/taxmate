import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";
import { DT, METHOD } from "../../lib/frappe";
import { useDocCount, useDocList } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { isAppProvider, spaRoleOf } from "../../lib/roles";
import { useListParams, type FilterTuple } from "../../lib/list";
import { datetime } from "../../lib/format";
import { t, tStatus } from "../../i18n/strings";
import { Card, PageHead, Pill } from "../../components/ui";
import { DataTable, ListFooter, type Column } from "../../components/DataTable";
import { FilterBar, SearchFilter, SelectFilter } from "../../components/filters";
import { invoicePath, logAction, logStatuses, type LogRow } from "./logActions";

const PAGE = 20;

export default function EInvoiceLog() {
  const session = useSession();
  const company = session.company || "";
  const { get, set, page, setPage, start } = useListParams(PAGE);
  const q = get("q");
  const status = get("status");
  const filters = useMemo<FilterTuple[]>(() => {
    const f: FilterTuple[] = [["company", "=", company]];
    if (q.trim()) f.push(["reference_name", "like", `%${q.trim()}%`]);
    if (status) f.push(["status", "=", status]);
    return f;
  }, [company, q, status]);
  const paused = !session.user || !company;
  const list = useDocList<LogRow>(DT.eInvoiceLog, {
    fields: ["name", "status", "reference_name", "reference_doctype", "company", "modified",
      "asp_document_id", "uuid", "absence_reference"],
    filters, orderBy: { field: "modified", order: "desc" }, limit: PAGE, limit_start: start,
  }, paused ? null : undefined);
  const count = useDocCount(DT.eInvoiceLog, filters, undefined, paused ? null : undefined);
  const total = count.data ?? 0;
  const refresh = () => Promise.all([list.mutate(), count.mutate()]);
  const canAct = isAppProvider(session) || ["owner", "accountant"].includes(spaRoleOf(session) ?? "");
  return (
    <>
      <PageHead title={t("nav.eInvoiceLog")}>
        <p className="sub">{t("elog.sub")}</p>
      </PageHead>
      <Card bodyClass="">
        <FilterBar>
          <SearchFilter value={q} onChange={(v) => set("q", v)} placeholder={t("elog.search")} />
          <SelectFilter value={status} onChange={(v) => set("status", v)} allLabel={t("elog.col.status")}
            options={logStatuses.map(value => ({ value, label: tStatus(value) }))} />
        </FilterBar>
        <LogTable key={JSON.stringify([company, q, status, page, session.user])}
          rows={list.data ?? []} company={company} canAct={canAct} refresh={refresh}
          filtered={!!(q || status)} loading={paused || list.isLoading} error={list.error || count.error} />
        {(page > 0 || total > PAGE) &&
          <ListFooter shown={list.data?.length ?? 0} total={total} page={page} pageSize={PAGE} onPage={setPage} />}
      </Card>
    </>
  );
}

function LogTable({ rows, company, canAct, refresh, filtered, loading, error }: {
  rows: LogRow[]; company: string; canAct: boolean; refresh: () => Promise<unknown>;
  filtered: boolean; loading: boolean; error: unknown;
}) {
  const nav = useNavigate();
  const [picked, setPicked] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const retry = useFrappePostCall<{ message: { submitted: string[] } }>(METHOD.bulkGenerateEInvoices);
  const sync = useFrappePostCall<{ message: string | null }>(METHOD.syncEInvoiceStatus);
  const eligible = rows.filter(row => logAction(row, company));
  const selected = eligible.filter(row => picked.has(row.name));

  async function run(kind: "retry" | "sync") {
    if (running.current || !canAct) return;
    running.current = true;
    setBusy(true);
    setNotice("");
    const failed: string[] = [];
    const completed = new Set<string>();
    try {
      for (const row of selected) {
        if (!mounted.current) break;
        const action = logAction(row, company);
        if (!action || action.kind !== kind) continue;
        try {
          const ok = action.kind === "sync"
            ? (await sync.call(action.args)).message
            : (await retry.call(action.args)).message.submitted.includes(row.reference_name!);
          if (ok) completed.add(row.name);
          else failed.push(row.reference_name!);
        } catch {
          failed.push(row.reference_name!);
        }
      }
      setPicked(prev => new Set([...prev].filter(name => !completed.has(name))));
      const summary = t("elog.processed") + " " + completed.size;
      setNotice(failed.length ? summary + ". " + t("elog.unconfirmed") + " " + failed.join(", ") : summary);
      await refresh();
    } catch {
      setNotice(t("elog.refreshFailed"));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const columns: Column<LogRow>[] = [
    { key: "reference_name", role: "title", header: t("elog.col.invoice"), cell: row => {
      const path = invoicePath(row);
      return path ? <Link onClick={e => e.stopPropagation()} to={path}>{row.reference_name}</Link> : "—";
    }},
    { key: "status", role: "status", header: t("elog.col.status"), cell: row =>
      <Pill cls={row.status === "Accepted" ? "p-done" : ["Failed", "Rejected"].includes(row.status ?? "")
        ? "p-overdue" : row.status === "Cancelled" ? "p-flat" : "p-open"}>{tStatus(row.status)}</Pill> },
    { key: "name", role: "meta", header: t("elog.col.log"), cell: row =>
      <Link onClick={e => e.stopPropagation()} to={"/e-invoice-log/" + encodeURIComponent(row.name)}>{row.name}</Link> },
    { key: "asp_document_id", role: "meta", header: t("einv.col.aspId"), cell: row => row.asp_document_id || "—" },
    { key: "modified", role: "meta", header: t("elog.col.updated"), cell: row => datetime(row.modified) },
  ];
  return (
    <>
      {canAct && rows.some(r => r.status === "Failed" && !logAction(r, company)) &&
        <p className="compliance-note">{t("elog.evidence")}</p>}
      {canAct && selected.length > 0 && <div className="compliance-tools">
        <span>{selected.length} {t("inv.bulk.selected")}</span>
        {(["retry", "sync"] as const).map(kind => {
          const n = selected.filter(row => logAction(row, company)?.kind === kind).length;
          return n ? <button key={kind} type="button" className="btn ghost" disabled={busy}
            onClick={() => void run(kind)}>{t("elog." + kind)} ({n})</button> : null;
        })}
      </div>}
      {(busy || notice) && <p className="compliance-note" role="status">{busy ? t("elog.processing") : notice}</p>}
      <DataTable rows={rows} columns={columns} rowKey={row => row.name}
        selection={canAct && eligible.length ? {
          picked, selectable: row => !busy && !!logAction(row, company),
          onToggle: id => setPicked(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
          }),
          onToggleAll: checked => setPicked(new Set(checked ? eligible.map(row => row.name) : [])),
        } : undefined}
        state={{ isLoading: loading, error, onRetry: () => void refresh() }}
        emptyLabel={filtered ? t("list.emptyGeneric") : t("elog.empty")}
        onOpen={row => nav("/e-invoice-log/" + encodeURIComponent(row.name))} />
    </>
  );
}
