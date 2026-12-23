import TransactionTabs, { useExtraFields } from "../../components/TransactionTabs";
/**
 * Material Request form (new + edit).
 * Importers: App.tsx routes /material-requests/new and /material-requests/:name/edit.
 * API: taxmate.api.resource.insert/save on Material Request; taxmate.api.workflow.submit.
 * Schema: material_request_type, transaction_date, schedule_date, items[{item_code,qty,warehouse,uom}].
 * User: "Implement the plan as specified… complete all the to-dos."
 */
import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import { DT, METHOD } from "../../lib/frappe";
import { useDoc, useInsert, useSave } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { canSubmitSales } from "../../lib/roles";
import { parseNum, toIsoDate } from "../../lib/format";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import { FormActions, FormLayout, ReadinessCard } from "../../components/form";
import LinkField from "../../components/LinkField";
import { WarehouseQtyNote } from "../../components/txnFields";
import LineItems, { type LineField } from "../../components/LineItems";

const MR_TYPES = ["Purchase", "Material Transfer", "Material Issue", "Manufacture", "Subcontracting", "Customer Provided"] as const;
type MRType = (typeof MR_TYPES)[number];

type Line = {
  item_code: string; item_name?: string; qty: number; warehouse?: string; from_warehouse?: string; uom?: string; schedule_date?: string;
};
type Doc = {
  name: string; material_request_type?: string; transaction_date?: string; schedule_date?: string;
  docstatus?: number; set_warehouse?: string; from_warehouse?: string; customer?: string;
  items?: { item_code?: string; item_name?: string; qty?: number; warehouse?: string; from_warehouse?: string; uom?: string; schedule_date?: string; }[];
};

const today = toIsoDate(new Date());
const plus = (d: number) => { const dt = new Date(); dt.setDate(dt.getDate() + d); return toIsoDate(dt); };
const blank = (scheduleDate = ""): Line => ({ item_code: "", item_name: "", qty: 1, warehouse: "", schedule_date: scheduleDate });

function mrTypeLabel(p: MRType): string {
  if (p === "Purchase") return t("mr.purpose.purchase");
  if (p === "Material Transfer") return t("mr.purpose.transfer");
  if (p === "Material Issue") return t("mr.purpose.issue");
  if (p === "Subcontracting") return t("mr.purpose.subcontract");
  if (p === "Customer Provided") return t("mr.purpose.customer");
  return t("mr.purpose.manufacture");
}

export default function MaterialRequestForm() {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const session = useSession();
  const isNew = name === "new";
  const canSubmit = canSubmitSales(session.roles, "Material Request");

  const existing = useDoc<Doc>(DT.materialRequest, isNew ? undefined : name, isNew ? null : name, { isPaused: () => isNew });
  const extra = useExtraFields();
  const create = useInsert();
  const update = useSave();
  const submitCall = useFrappePostCall(METHOD.submit);
  const itemCall = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.getItemDetails);

  const [mrType, setMrType] = useState<MRType>("Purchase");
  const [txDate, setTxDate] = useState(today);
  const [scheduleDate, setScheduleDate] = useState(plus(7));
  const [setWarehouse, setSetWarehouse] = useState("");
  const [fromWarehouse, setFromWarehouse] = useState("");
  const [customer, setCustomer] = useState("");
  const [lines, setLines] = useState<Line[]>([blank(plus(7))]);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    const d = existing.data;
    if (!d) return;
    setMrType((d.material_request_type as MRType) || "Purchase");
    setTxDate(d.transaction_date || today);
    setScheduleDate(d.schedule_date || plus(7));
    setSetWarehouse(d.set_warehouse || "");
    setFromWarehouse(d.from_warehouse || "");
    setCustomer(d.customer || "");
    const ls = (d.items ?? []).map((it) => ({
      item_code: it.item_code || "",
      item_name: it.item_name || "",
      qty: Number(it.qty) || 1,
      warehouse: it.warehouse || "",
      from_warehouse: it.from_warehouse || "",
      uom: it.uom,
      schedule_date: it.schedule_date || d.schedule_date || plus(7),
    }));
    setLines(ls.length ? ls : [blank()]);
  }, [existing.data]);

  const checks = useMemo(() => [
    { label: t("mr.purpose"), ok: !!mrType },
    { label: t("quot.date"), ok: !!txDate },
    { label: t("mr.customer"), ok: mrType !== "Customer Provided" || !!customer },
    { label: t("inv.lines"), ok: lines.length > 0 && lines.every((l) => l.item_code) },
  ], [mrType, txDate, customer, lines]);

  const ready = checks.every((c) => c.ok);

  function setLine(i: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }

  async function pickItem(idx: number, item_code: string) {
    setLine(idx, { item_code });
    if (!item_code) return;
    try {
      const r = await itemCall.call({
        ctx: {
          item_code,
          doctype: DT.materialRequest,
          company: session.company,
          qty: lines[idx]?.qty || 1,
          warehouse: lines[idx]?.warehouse || setWarehouse || undefined,
        },
      });
      const m = r?.message ?? {};
      setLine(idx, {
        item_code,
        item_name: m.item_name ? String(m.item_name) : lines[idx]?.item_name,
        uom: m.uom ? String(m.uom) : lines[idx]?.uom,
        warehouse: m.warehouse ? String(m.warehouse) : lines[idx]?.warehouse || setWarehouse || "",
      });
    } catch { /* itemCall.error */ }
  }

  async function save(shouldSubmit: boolean) {
    setBusy(true); setSaveError(null);
    try {
      const isTransfer = mrType === "Material Transfer";
      const payload = {
        ...extra.payload,
        company: session.company,
        material_request_type: mrType,
        transaction_date: txDate,
        schedule_date: scheduleDate,
        set_warehouse: setWarehouse || undefined,
        from_warehouse: isTransfer ? fromWarehouse || undefined : undefined,
        customer: mrType === "Customer Provided" ? customer || undefined : undefined,
        items: lines.map((l) => ({
          item_code: l.item_code,
          qty: l.qty,
          warehouse: l.warehouse || setWarehouse || undefined,
          from_warehouse: isTransfer ? l.from_warehouse || fromWarehouse || undefined : undefined,
          uom: l.uom || undefined,
          schedule_date: l.schedule_date || scheduleDate,
        })),
      };
      const docname = isNew
        ? (await create.createDoc(DT.materialRequest, payload) as { name: string }).name
        : (await update.updateDoc(DT.materialRequest, name, payload), name);
      if (shouldSubmit) await submitCall.call({ doc: { doctype: DT.materialRequest, name: docname } });
      nav(`/material-requests/${encodeURIComponent(docname)}`);
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;
  if (!isNew && existing.data && existing.data.docstatus !== 0) return <Navigate to={`/material-requests/${encodeURIComponent(name)}`} replace />;

  const whFilters = session.company
    ? [["company", "=", session.company], ["is_group", "=", 0]] as [string, string, string][]
    : undefined;

  return (
    <>
      <PageHead
        eyebrow={<button type="button" className="btn quiet" onClick={() => nav("/material-requests")}>{t("nav.materialRequests")}</button>}
        title={isNew ? t("mr.new") : t("inv.edit")}
        actions={
          <FormActions
            onDiscard={() => nav("/material-requests")}
            onSave={() => void save(false)}
            onSubmit={canSubmit ? () => void save(true) : undefined}
            busy={busy} ready={ready} submitLabel={t("inv.submit")}
          />
        }
      />
      {saveError && <ErrorBox error={saveError} />}
      <TransactionTabs
        doctype={DT.materialRequest}
        name={isNew ? "" : name}
        doc={{ ...existing.data, material_request_type: mrType, customer }}
        managed={"material_request_type transaction_date schedule_date set_warehouse from_warehouse customer items".split(" ")}
        extra={extra}
        busy={busy}
      >
      <FormLayout aside={<ReadinessCard checks={checks} title={t("soc.ready")} caption={t("soc.readyCap")} />}>
        <Card num={1} title={t("mr.purpose")}>
          <div className="grid2">
            <Field label={t("mr.purpose")} required>
              <select className="ctl" value={mrType} onChange={(e) => setMrType(e.target.value as MRType)}>
                {MR_TYPES.map((p) => <option key={p} value={p}>{mrTypeLabel(p)}</option>)}
              </select>
            </Field>
            <Field label={t("quot.date")} required htmlFor="mr-date">
              <input id="mr-date" className="ctl" type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} />
            </Field>
            <Field label={t("mr.requiredBy")} htmlFor="mr-sched">
              <input id="mr-sched" className="ctl" type="date" value={scheduleDate} onChange={(e) => {
                const next = e.target.value;
                setScheduleDate(next);
                setLines((ls) => ls.map((l) => (
                  !l.schedule_date || l.schedule_date === scheduleDate ? { ...l, schedule_date: next } : l
                )));
              }} />
            </Field>
            {mrType === "Customer Provided" && (
              <Field label={t("mr.customer")} required>
                <LinkField doctype={DT.customer} value={customer} onChange={setCustomer} />
              </Field>
            )}
            <Field label={t("mr.warehouse")}>
              <LinkField doctype={DT.warehouse} filters={whFilters as never}
                value={setWarehouse} onChange={setSetWarehouse} />
            </Field>
            {mrType === "Material Transfer" && (
              <Field label={t("se.warehouse.from")}>
                <LinkField doctype={DT.warehouse} filters={whFilters as never}
                  value={fromWarehouse} onChange={setFromWarehouse} />
              </Field>
            )}
          </div>
        </Card>
        <Card num={2} title={t("mr.items")} bodyClass={null as unknown as string}>
          <LineItems<Line>
            rows={lines}
            showIndex
            onRemove={(i) => setLines((ls) => ls.filter((_, j) => j !== i))}
            addLabel={t("mr.addLine")}
            onAdd={() => setLines((ls) => [...ls, blank(scheduleDate)])}
            fields={([
              {
                key: "item", label: t("f.itemCode"), slot: "title", td: { minWidth: 180 },
                render: (l, i) => (
                  <>
                    <LinkField doctype={DT.item} value={l.item_code}
                      filters={session.company ? [["disabled", "=", 0], ["custom_company", "=", session.company]] : [["disabled", "=", 0]]}
                      onChange={(v) => void pickItem(i, v)} />
                    <WarehouseQtyNote item={l.item_code} warehouse={l.warehouse || setWarehouse} company={session.company} />
                  </>
                ),
              },
              {
                key: "itemName", label: t("f.itemName"), slot: "primary", td: { minWidth: 180 },
                render: (l) => (
                  <span className="iname" style={{ fontSize: 13, color: "var(--text)", fontWeight: 500 }}>
                    {l.item_name || "—"}
                  </span>
                ),
              },
              {
                key: "qty", label: t("sod.col.qty"), slot: "primary", numeric: true,
                render: (l, i) => (
                  <input className="ctl mini nn" style={{ width: 80 }} value={l.qty}
                    onChange={(e) => setLine(i, { qty: parseNum(e.target.value) })} />
                ),
              },
              {
                key: "uom", label: t("mr.uom"),
                render: (l) => <>{l.uom || "—"}</>,
              },
              {
                key: "warehouse", label: t("mr.warehouse"), td: { minWidth: 160 },
                render: (l, i) => (
                  <LinkField doctype={DT.warehouse} filters={whFilters as never}
                    value={l.warehouse || setWarehouse || ""}
                    onChange={(v) => setLine(i, { warehouse: v })} />
                ),
              },
              {
                /* Per-line required-by date — the reason a line exists on a
                   material request, so it stays on the card face. */
                key: "sched", label: t("mr.requiredBy"), slot: "primary",
                render: (l, i) => (
                  <input className="ctl" type="date" value={l.schedule_date || scheduleDate}
                    onChange={(e) => setLine(i, { schedule_date: e.target.value })} />
                ),
              },
              ...(mrType === "Material Transfer" ? [{
                key: "from", label: t("se.warehouse.from"), td: { minWidth: 180 },
                render: (l: Line, i: number) => (
                  <LinkField doctype={DT.warehouse} filters={whFilters as never}
                    value={l.from_warehouse || ""} onChange={(v) => setLine(i, { from_warehouse: v })} />
                ),
              }] : []),
            ]) as LineField<Line>[]}
          />
        </Card>
      </FormLayout>
      </TransactionTabs>
    </>
  );
}
