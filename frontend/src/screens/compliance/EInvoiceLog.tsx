import { EmptyRegister, RegisterIntro } from "../../components/UaeWorkspace";
/**
 * E-Invoice Log — bulk queue + failure triage UI (Phase 23).
 * Importers: App.tsx route /e-invoice-log.
 * API: taxmate.api.resource.get_list on UAE E-Invoice Log;
 *   taxmate.uae_e_invoicing.utils.e_invoice.generate_e_invoice (retry);
 *   taxmate.uae_e_invoicing.utils.e_invoice.sync_status_from_asp (sync);
 *   taxmate.uae_e_invoicing.utils.e_invoice.bulk_generate_e_invoices.
 * Schema: name, status (Select), reference_name, reference_doctype, company, modified, asp_document_id.
 * User: "Implement the plan… complete all the to-dos."
 */
import { useEffect, useMemo, useState } from "react";

import { canWrite } from "../../lib/roles";
import { Link, useNavigate } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import { DT, METHOD } from "../../lib/frappe";
import { useDocCount, useDocList } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { useListParams, type FilterTuple } from "../../lib/list";
import { datetime } from "../../lib/format";
import { getLang } from "../../lib/i18n";
import { t, tStatus } from "../../i18n/strings";
import { Card, ErrorBox, PageHead, Pill } from "../../components/ui";
import { DataTable, ListFooter, type Column } from "../../components/DataTable";
import { FilterBar, SearchFilter, SelectFilter } from "../../components/filters";

const PAGE = 20;

const STATUS_OPTIONS = ["Failed","Rejected","Queued","Submitted","Generated","Accepted","Draft","Cancelled"];

type Row = {
  name: string;
  status?: string;
  reference_name?: string;
  reference_doctype?: string;
  company?: string;
  modified?: string;
  asp_document_id?: string;
};

function elogPill(status?: string): string {
  if (status === "Accepted") return "p-done";
  if (status === "Failed" || status === "Rejected") return "p-cxl";
  if (status === "Queued" || status === "Submitted" || status === "Generated") return "p-open";
  return "p-draft";
}

export default function EInvoiceLog() {
  const nav = useNavigate();
  const session = useSession();
  const { get, set, page, setPage, start } = useListParams(PAGE);
  const q = get("q");
  const statusFilter = get("status");
  const company = session.company;
  const paused = !session.user || !company;

  const [selected, setSelected] = useState<Set<string>>(new Set());
  useEffect(() => setSelected(new Set()), [company, page, q, statusFilter]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const generateCall = useFrappePostCall(METHOD.generateEInvoice);
  const syncCall = useFrappePostCall(METHOD.syncEInvoiceStatus);

  const filters = useMemo<FilterTuple[]>(() => {
    const f: FilterTuple[] = company ? [["company", "=", company]] : [];
    if (q.trim()) f.push(["reference_name", "like", `%${q.trim()}%`]);
    if (statusFilter) f.push(["status", "=", statusFilter]);
    return f;
  }, [company, q, statusFilter]);

  const list = useDocList<Row>(DT.eInvoiceLog, {
    fields: ["name", "status", "reference_name", "reference_doctype", "company", "modified", "asp_document_id"],
    filters,
    orderBy: { field: "modified", order: "desc" },
    limit: PAGE,
    limit_start: start,
  }, paused ? null : undefined);

  const count = useDocCount(DT.eInvoiceLog, filters, undefined, paused ? null : undefined);
  const rows = list.data ?? [];
  const total = count.data ?? 0;

  function toggleSelect(name: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === rows.length) setSelected(new Set());
    else setSelected(new Set(rows.map((r) => r.name)));
  }

  const ar = getLang() === "ar";
  const chosen = rows.filter(row => selected.has(row.name));
  const canRetry = chosen.length > 0 && chosen.every(row =>
    row.reference_name && (row.reference_doctype===DT.salesInvoice || row.reference_doctype===DT.purchaseInvoice)
    && (row.status==="Failed" || row.status==="Rejected"));
  const canSync = chosen.length > 0 && chosen.every(row => row.asp_document_id);
  async function processSelection(retry: boolean) {
    if (busy || !(retry ? canRetry : canSync)) return;
    if (retry && !window.confirm(ar ? "إعادة إرسال الفواتير المحددة إلى مزود الخدمة؟" :
      "Resend the selected invoices to the service provider?")) return;
    setBusy(true);
    setActionError(null);
    try {
      for (const row of chosen) {
        if (retry) {
          await generateCall.call({docname:row.reference_name, doctype:row.reference_doctype});
        } else {
          const result = await syncCall.call({log_name:row.name});
          if (!result.message) throw new Error(ar ? "لم يُرجع المزود حالة الفاتورة." : "The provider returned no status for " + row.name);
        }
        setSelected(prev => {const next=new Set(prev); next.delete(row.name); return next;});
      }
    } catch (e) { setActionError(e); }
    finally { setBusy(false); void list.mutate(); }
  }

  const writable = canWrite(session);
  const columns: Column<Row>[] = [
    { key: "name", role: "subtitle", header: t("nav.eInvoiceLog"), cell: r => (
      <Link onClick={e => e.stopPropagation()} to={"/e-invoice-log/" + encodeURIComponent(r.name)}>{r.name}</Link>
    ) },
    {
      key: "select", role: "meta",
      header: <input type="checkbox" disabled={busy} onClick={e => e.stopPropagation()} checked={selected.size === rows.length && rows.length > 0} onChange={toggleAll} aria-label={t("list.selectAll")} />,
      cell: (r) => <input type="checkbox" disabled={busy} onClick={e => e.stopPropagation()} checked={selected.has(r.name)} onChange={() => toggleSelect(r.name)} aria-label={r.name} />,
    },
    { key: "reference_name", role: "title", header: t("elog.col.invoice"), cell: (r) => {
      const base = r.reference_doctype===DT.salesInvoice ? "/invoices/" : r.reference_doctype===DT.purchaseInvoice ? "/purchase-invoices/" : "";
      return base && r.reference_name ? <Link onClick={e=>e.stopPropagation()} to={base+encodeURIComponent(r.reference_name)}>{r.reference_name}</Link> : r.reference_name || "—";
    } },
    {
      key: "status", role: "status",
      header: t("elog.col.status"),
      cell: (r) => <Pill cls={elogPill(r.status)}>{tStatus(r.status)}</Pill>,
    },
    { key: "modified", role: "meta", header: t("elog.col.updated"), cell: (r) => datetime(r.modified) },
    { key: "asp_document_id", header: t("einv.col.aspId"), cell: (r) => r.asp_document_id ? <span className="uae-provider-id" title={r.asp_document_id}>{r.asp_document_id}</span> : "—" },
  ];

  const empty = !paused && !list.isLoading && !list.error && !q && !statusFilter && !page && list.data?.length === 0;
  return (
    <>
      <PageHead title={t("nav.eInvoiceLog")} />
      <RegisterIntro empty={empty} />
      {actionError && <ErrorBox error={actionError} />}
      {empty ? <EmptyRegister /> : <Card bodyClass={null}>
        <div className="list-toolbar">
        <FilterBar>
          <SearchFilter value={q} onChange={(v) => set("q", v)} placeholder={t("elog.search")} />
          <SelectFilter value={statusFilter} onChange={(v) => set("status", v)} allLabel={t("elog.col.status")} options={STATUS_OPTIONS.map(value => ({ value, label: tStatus(value) }))} />
        </FilterBar>
        </div>
        {writable && selected.size > 0 && (
          <div className="uae-log-actions">
            <span className="uae-count">{selected.size} {t("inv.bulk.selected")}</span>
            <button className="btn" onClick={() => void processSelection(true)} disabled={busy || !canRetry}>
              {busy ? t("common.saving") : t("elog.retry")}
            </button>
            <button className="btn ghost" onClick={() => void processSelection(false)} disabled={busy || !canSync}>
              {t("elog.sync")}
            </button>
          </div>
        )}
        <DataTable
          rows={rows}
          columns={writable ? columns : columns.filter(c => c.key !== "select")}
          rowKey={(r) => r.name}
          state={{ isLoading: paused || list.isLoading, error: list.error, onRetry: () => list.mutate() }}
          emptyLabel={t("elog.empty")}
          onOpen={r => nav("/e-invoice-log/"+encodeURIComponent(r.name))}
        />
        {(page > 0 || rows.length === PAGE || Number(total) > PAGE) && <ListFooter shown={rows.length} total={total} page={page} pageSize={PAGE} onPage={setPage} />}
      </Card>}
    </>
  );
}
