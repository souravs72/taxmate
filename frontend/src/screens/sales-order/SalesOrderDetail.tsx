import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  useFrappePostCall,
} from "frappe-react-sdk";

import type { SalesOrder, SalesOrderItem } from "../../types/erpnext";
import { DT, METHOD } from "../../lib/frappe";
import { useOpenMapped } from "../../lib/openMapped";
import { useDoc, useInsert } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { canCancelSales, canSubmitSales, canWrite } from "../../lib/roles";
import { date, money, pct } from "../../lib/format";
import { SO_PILL_CLASS, isLate, toUiStatus } from "../../lib/status";
import { t } from "../../i18n/strings";
import { TxnTotals } from "../../components/txnFields";
import { productDiscountTotal, readDiscountBasis } from "../../lib/txn";
import { Card, ErrorBox, Loading, PageHead, Pill, SumRow } from "../../components/ui";
import DetailActions from "../../components/DetailActions";
import HoldReasonDialog from "../../components/HoldReasonDialog";
import DocTabShell from "../../components/DocTabShell";
import UpdateItems from "../../components/UpdateItems";
import LinkField from "../../components/LinkField";
import { useDeleteDraftAction } from "../../lib/useDraftDelete";
import { PrintLangButtons } from "../../components/PrintLangButtons";
import { isNative } from "../../mobile/platform";

type Doc = SalesOrder & { items: SalesOrderItem[] };
type WoRow = {
  item_code?: string; item_name?: string; bom?: string; pending_qty?: number;
  sales_order_item?: string; warehouse?: string; description?: string; selected?: boolean;
};

export default function SalesOrderDetail() {
  const { name = "" } = useParams();
  const deleteAction = useDeleteDraftAction({ doctype: DT.salesOrder, name, listPath: "/orders" });
  const nav = useNavigate();

  const { data, error, isLoading, mutate } = useDoc<Doc>(DT.salesOrder, name);

  /* Delivery notes and invoices raised against this order. The link lives on
     the child rows, but listing a child doctype straight from the client is
     refused by has_child_permission (frappe/permissions.py:837) — it came
     back 403 and the panel rendered empty, which reads as "none". The server
     method filters the parent doctypes instead.                          */

  /* Both mappers return an UNSAVED document — verified in ERPNext v16
     (sales_order.py:1356, :1172). Mapping alone leaves nothing behind, so
     each button maps, inserts the draft, then opens it.                   */
  const makeDn = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makeDeliveryNote);
  const makeSi = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makeSalesInvoice);
  const submitCall = useFrappePostCall(METHOD.submit);
  const cancelCall = useFrappePostCall(METHOD.cancel);
  const amendCall = useFrappePostCall<{ message: { name: string } }>(METHOD.amend);
  const setStatus = useFrappePostCall(METHOD.setSalesOrderStatus);
  const makePick = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makeSalesOrderPickList);
  const makeMr = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makeSalesOrderMaterialRequest);
  const makePayReq = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makePaymentRequest);
  const makeInward = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makeSubcontractingInward);
  const paymentRequest = useOpenMapped("/payment-requests");
  const deliveryNote = useOpenMapped("/delivery-notes");
  const inward = useOpenMapped("/subcontracting-inward-orders");
  const makeWo = useFrappePostCall<{ message: { names?: string[] } }>(METHOD.makeSalesOrderWorkOrders);
  const loadWo = useFrappePostCall<{ message: { items?: WoRow[] } }>(METHOD.salesOrderWorkOrderItems);
  const create = useInsert();
  const session = useSession();
  const canSubmit = canSubmitSales(session.roles, "Sales Order");
  const canCancel = canCancelSales(session.roles);
  const [busy, setBusy] = useState<"" | "dn" | "si">("");
  const [mapError, setMapError] = useState<unknown>(null);
  const [askHold, setAskHold] = useState(false);
  const [askUpdate, setAskUpdate] = useState(false);
  const [statusError, setStatusError] = useState<unknown>(null);
  const [woRows, setWoRows] = useState<WoRow[] | null>(null);

  async function createDownstream(kind: "dn" | "si") {
    setBusy(kind);
    setMapError(null);
    try {
      const call = kind === "dn" ? makeDn.call : makeSi.call;
      const doctype = kind === "dn" ? DT.deliveryNote : DT.salesInvoice;
      const res = await call({ source_name: name });
      const mapped = res?.message;
      if (!mapped) throw new Error(t("doc.err.mapFailed"));
      /* The mapped doc carries a placeholder name and local-only flags — drop
         them so the insert autonames instead of colliding.                 */
      const body: Record<string, unknown> = { ...(mapped as Record<string, unknown>) };
      delete body.name;
      delete body.doctype;
      delete body.__islocal;
      delete body.__unsaved;
      const created = await create.createDoc(doctype, body);
      const newName = (created as { name: string }).name;
      if (kind === "si") nav(`/invoices/${encodeURIComponent(newName)}`);
      else nav(`/delivery-notes/${encodeURIComponent(newName)}`);
    } catch (err) {
      setMapError(err);
    } finally {
      setBusy("");
    }
  }

  async function mapDraft(
    call: (args: { source_name: string }) => Promise<{ message?: Record<string, unknown> } | undefined>,
    doctype: string,
    path: string,
  ) {
    setBusy("dn");
    setMapError(null);
    try {
      const res = await call({ source_name: name });
      const mapped = res?.message;
      if (!mapped) throw new Error(t("doc.err.mapFailed"));
      const body: Record<string, unknown> = { ...mapped };
      delete body.name;
      delete body.doctype;
      delete body.__islocal;
      delete body.__unsaved;
      const created = await create.createDoc(doctype, body) as { name: string };
      nav(`${path}${encodeURIComponent(created.name)}`);
    } catch (err) {
      setMapError(err);
    } finally {
      setBusy("");
    }
  }

  async function openWorkOrders() {
    setBusy("dn");
    setMapError(null);
    try {
      const res = await loadWo.call({ source_name: name });
      const items = res?.message?.items ?? [];
      if (!items.length) throw new Error(t("doc.err.mapFailed"));
      setWoRows(items.map((row) => ({ ...row, selected: true })));
    } catch (err) {
      setMapError(err);
    } finally {
      setBusy("");
    }
  }

  async function confirmWorkOrders() {
    const chosen = (woRows ?? []).filter((row) => row.selected && row.bom && Number(row.pending_qty) > 0);
    if (!chosen.length) {
      setMapError(new Error(t("doc.err.mapFailed")));
      return;
    }
    setBusy("dn");
    setMapError(null);
    try {
      const res = await makeWo.call({ source_name: name, items: chosen });
      const next = res?.message?.names?.[0];
      if (!next) throw new Error(t("doc.err.mapFailed"));
      setWoRows(null);
      nav(`/work-orders/${encodeURIComponent(next)}`);
    } catch (err) {
      setMapError(err);
    } finally {
      setBusy("");
    }
  }

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  const ui = toUiStatus(data.status);
  const lines = data.items ?? [];
  const held = data.status === "On Hold";
  const closed = data.status === "Closed";
  const stillOpen = (data.per_delivered ?? 0) < 100 || (data.per_billed ?? 0) < 100;
  const deliverable = !!data.has_unit_price_items || lines.some((row) => (
    !row.delivered_by_supplier && Number(row.qty) > Number(row.delivered_qty || 0)
  ));
  const canDeliver = data.docstatus === 1 && !held && !closed && data.order_type !== "Maintenance"
    && !data.skip_delivery_note && (data.per_delivered ?? 0) < 100 && deliverable;
  const canBill = data.docstatus === 1 && !held && !closed
    && ((data.per_billed ?? 0) < 100 || !!data.is_subcontracted);
  const canPay = data.docstatus === 1 && !closed && (data.per_billed ?? 0) < 100;
  const canPick = data.docstatus === 1 && !held && !closed && !data.is_subcontracted
    && (data.per_picked ?? 0) < 100 && (data.per_delivered ?? 0) < 100;
  const canRequest = data.docstatus === 1 && !held && !closed && !data.is_subcontracted
    && data.order_type !== "Maintenance" && (!data.order_type || (data.per_delivered ?? 0) < 100);
  const canMakeWork = canDeliver && !data.is_subcontracted;
  const canUpdate = data.docstatus === 1 && data.status !== "Closed" && data.status !== "Completed"
    && (data.per_delivered ?? 0) < 100 && (data.per_billed ?? 0) < 100;
  const canHoldOrClose = canSubmit && data.docstatus === 1 && !closed && stillOpen;
  const canResume = canSubmit && data.docstatus === 1 && held;
  const canReopen = canSubmit && data.docstatus === 1 && closed;

  async function changeStatus(status: string, reason?: string) {
    setStatusError(null);
    try {
      await setStatus.call({ name, status, reason });
      await mutate();
      return true;
    } catch (err) {
      setStatusError(err);
      return false;
    }
  }
  const late = isLate(data);
  const vat = data.total_taxes_and_charges ?? 0;
  const net = data.net_total ?? 0;
  const grand = data.grand_total ?? 0;
  const advance = data.advance_paid ?? 0;


  return (
    <>
      <PageHead
        eyebrow={
          <>
            <button type="button" className="btn quiet" onClick={() => nav("/orders")}>
              {t("nav.salesOrders")}
            </button>{" / "}{data.name}
          </>
        }
        title={data.customer_name || data.customer}
        actions={
          <DetailActions
            doctype={DT.salesOrder}
            name={name}
            draft={data.docstatus === 0}
            submitted={data.docstatus === 1}
            cancelled={data.docstatus === 2}
            canSubmit={canSubmit}
            canCancel={canCancel}
            canWrite={canWrite(session)}
            busy={submitCall.loading || cancelCall.loading || amendCall.loading || !!busy || deliveryNote.busy || deleteAction.loading}
            onEdit={() => nav(`/orders/${encodeURIComponent(name)}/edit`)}
            onSubmit={() => void submitCall.call({ doc: { doctype: DT.salesOrder, name } }).then(() => mutate())}
            onDelete={deleteAction.onDelete}
            onCancel={() => void cancelCall.call({ doctype: DT.salesOrder, name }).then(() => mutate())}
            onAmend={async () => {
              const res = await amendCall.call({ doctype: DT.salesOrder, name });
              const newName = res?.message?.name;
              if (newName) nav(`/orders/${encodeURIComponent(newName)}/edit`);
              else mutate();
            }}
            create={[
              {
                key: "dn",
                label: deliveryNote.busy ? t("soc.saving") : t("sod.createDn"),
                hidden: !canDeliver,
                disabled: !!busy || deliveryNote.busy,
                onClick: () => { void deliveryNote.open(() => makeDn.call({ source_name: name })); },
              },
              {
                key: "si",
                label: busy === "si" ? t("soc.saving") : t("sod.createSi"),
                hidden: !canBill,
                disabled: !!busy,
                onClick: () => { void createDownstream("si"); },
              },
              {
                key: "pick",
                label: t("nav.pickLists"),
                hidden: !canPick,
                disabled: !!busy,
                onClick: () => { void mapDraft(makePick.call, DT.pickList, "/pick-lists/"); },
              },
              {
                key: "mr",
                label: t("nav.materialRequests"),
                hidden: !canRequest,
                disabled: !!busy,
                onClick: () => { void mapDraft(makeMr.call, DT.materialRequest, "/material-requests/"); },
              },
              {
                key: "wo",
                label: t("nav.workOrders"),
                hidden: !canMakeWork,
                disabled: !!busy,
                onClick: () => { void openWorkOrders(); },
              },
              {
                key: "payment",
                label: t("sod.createPayment"),
                hidden: !canPay,
                onClick: () => nav(`/payments/new?dt=${encodeURIComponent(DT.salesOrder)}&dn=${encodeURIComponent(name)}`),
              },
              {
                key: "payreq",
                label: t("doc.paymentRequest"),
                hidden: !(data.docstatus === 1 && !closed && (data.per_billed ?? 0) < 100),
                disabled: paymentRequest.busy,
                onClick: () => { void paymentRequest.open(() => makePayReq.call({ reference_doctype: DT.salesOrder, reference_name: name })); },
              },
              {
                key: "inward",
                label: t("doc.subInward"),
                hidden: !(data.docstatus === 1 && !held && !closed && !!data.is_subcontracted
                  && (data.items ?? []).some((row) => Number(row.qty) !== Number(row.subcontracted_qty || 0))),
                disabled: inward.busy,
                onClick: () => { void inward.open(() => makeInward.call({ source_name: name })); },
              },
            ]}
            menu={[
              {
                key: "update",
                label: t("upd.title"),
                hidden: !canUpdate,
                onClick: () => setAskUpdate(true),
              },
              {
                key: "hold",
                label: t("act.hold"),
                hidden: !(canHoldOrClose && !held),
                disabled: setStatus.loading,
                onClick: () => setAskHold(true),
              },
              {
                key: "resume",
                label: t("act.resume"),
                hidden: !canResume,
                disabled: setStatus.loading,
                onClick: () => { void changeStatus("Draft"); },
              },
              {
                key: "close",
                label: t("hist.close"),
                hidden: !canHoldOrClose,
                disabled: setStatus.loading,
                onClick: () => { void changeStatus("Closed"); },
              },
              {
                key: "reopen",
                label: t("act.reopen"),
                hidden: !canReopen,
                disabled: setStatus.loading,
                onClick: () => { void changeStatus("Draft"); },
              },
            ]}
            extra={
              <>
                {!isNative() && (
                  <PrintLangButtons doctype={DT.salesOrder} name={name} />
                )}
              </>
            }
          />
        }
      >
        <p className="sub" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 7 }}>
          <Pill cls={SO_PILL_CLASS[ui]}>{t(`status.${ui}`)}</Pill>
          {late && <Pill cls="p-overdue">{t("so.late")}</Pill>}
          {data.po_no && <span className="pill p-flat">{t("txn.poLabel")} · {data.po_no}</span>}
        </p>
      </PageHead>

      <DocTabShell
        doctype={DT.salesOrder}
        name={name}
        doc={data as unknown as Record<string, unknown>}
        extras={
          <>
            <Card bodyClass="steps">
              <Step colour="var(--c-draft)" mark="✓" name={t("stage.draft")} value={date(data.transaction_date)} pctv={100} />
              <Step colour="var(--c-confirmed)" mark={data.docstatus === 1 ? "✓" : "○"} name={t("stage.confirmed")}
                value={data.docstatus === 1 ? date(data.transaction_date) : "—"} pctv={data.docstatus === 1 ? 100 : 0} />
              <Step colour="var(--c-delivered)" mark="◐" name={t("stage.delivered")}
                value={pct(data.per_delivered)} pctv={data.per_delivered ?? 0} />
              <Step colour="var(--c-billed)" mark="◔" name={t("stage.billed")}
                value={pct(data.per_billed)} pctv={data.per_billed ?? 0} />
            </Card>
            <Card bodyClass="cbody">
              <h2 style={{ margin: "0 0 13px", fontSize: 13.5, fontWeight: 600 }}>{t("sod.value")}</h2>
              <TxnTotals
                currency={data.currency || session.currency || "AED"}
                itemsTotal={data.total}
                productDiscount={productDiscountTotal(data.items ?? [])}
                orderDiscount={data.discount_amount}
                orderDiscountPercent={data.additional_discount_percentage}
                discountOn={readDiscountBasis(data.apply_discount_on, Number(data.discount_amount) > 0)}
                net={net}
                vat={vat}
                grand={grand}
                roundingAdjustment={data.rounding_adjustment}
                roundedTotal={data.rounded_total}
                netLabel={t("sod.net")}
                vatLabel={t("sod.vat")}
                grandLabel={t("sod.grand")}
              />
              {advance > 0 && <SumRow k={t("sod.advance")} v={money(advance)} cls="rule" currency={data.currency || session.currency || "AED"} />}
            </Card>
            {woRows && (
              <Card title={t("nav.workOrders")}>
                {woRows.map((row, index) => (
                  <div key={row.sales_order_item || index} className="grid3" style={{ marginBottom: 8 }}>
                    <label className="ctl">
                      <input type="checkbox" checked={!!row.selected} aria-label={row.item_code || "Item"}
                        onChange={(event) => setWoRows((current) => (current ?? []).map((item, i) => i === index ? { ...item, selected: event.target.checked } : item))} />
                      {" "}{row.item_code}
                    </label>
                    <LinkField doctype="BOM" value={row.bom || ""} filters={row.item_code ? [["item", "=", row.item_code], ["is_active", "=", 1]] : undefined}
                      onChange={(bom) => setWoRows((current) => (current ?? []).map((item, i) => i === index ? { ...item, bom } : item))} />
                    <input className="ctl" type="number" aria-label={t("common.quantity")} value={row.pending_qty ?? ""}
                      onChange={(event) => setWoRows((current) => (current ?? []).map((item, i) => i === index ? { ...item, pending_qty: Number(event.target.value) } : item))} />
                  </div>
                ))}
                <button type="button" className="btn" disabled={!!busy} onClick={() => void confirmWorkOrders()}>{t("soc.save")}</button>
                <button type="button" className="btn ghost" onClick={() => setWoRows(null)}>{t("soc.discard")}</button>
              </Card>
            )}
            {askUpdate ? (
              <UpdateItems
                open
                onClose={() => setAskUpdate(false)}
                doctype={DT.salesOrder}
                name={name}
                items={lines}
                onSaved={() => void mutate()}
              />
            ) : null}
          </>
        }
      >
        {(mapError || statusError || makeDn.error || deliveryNote.error || makeSi.error || paymentRequest.error || inward.error || submitCall.error || cancelCall.error || amendCall.error) && (
          <ErrorBox heading={false} error={submitCall.error ?? cancelCall.error ?? amendCall.error ?? statusError ?? mapError ?? makeDn.error ?? deliveryNote.error ?? makeSi.error ?? paymentRequest.error ?? inward.error} />
        )}
      </DocTabShell>
      {askHold ? (
        <HoldReasonDialog
          busy={setStatus.loading}
          onClose={() => setAskHold(false)}
          onConfirm={async (reason) => {
            const ok = await changeStatus("On Hold", reason);
            if (ok) setAskHold(false);
            return ok;
          }}
        />
      ) : null}
    </>
  );
}

function Step({ colour, mark, name, value, pctv }: {
  colour: string; mark: string; name: string; value: string; pctv: number;
}) {
  return (
    <div className="step">
      <div className="top">
        <span className="dot" style={{ background: colour }}>{mark}</span>
        <span className="nm">{name}</span>
      </div>
      <span className="val">{value}</span>
      <div className="sbar"><i style={{ width: `${pctv}%`, background: colour }} /></div>
    </div>
  );
}
