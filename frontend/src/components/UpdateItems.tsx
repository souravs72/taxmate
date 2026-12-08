/**
 * Desk's Update Items dialog, opened from the form toolbar
 * (sales_order.js refresh, purchase_order.js, quotation.js).
 * Callers: SalesOrderDetail.tsx, PurchaseOrderDetail.tsx, QuotationDetail.tsx,
 * SupplierQuotationDetail.tsx. API: taxmate.api.accounts.update_items.
 * Schema: item rows with docname, item_code, qty, rate. Desk's primary action is Update.
 * User: "In Sales Order the save draft button is coming at the bottom, why?
 * Ensure the complete form view is aligned with the frappe/erpnext app"
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";

import { METHOD } from "../lib/frappe";
import { itemPickerFilters } from "../lib/txn";
import { t } from "../i18n/strings";
import { ErrorBox } from "./ui";
import LinkField from "./LinkField";

type Row = {
  name?: string;
  item_code?: string;
  qty?: number;
  rate?: number;
  uom?: string;
  conversion_factor?: number;
  description?: string;
  delivery_date?: string;
  schedule_date?: string;
  warehouse?: string;
  fg_item?: string;
  fg_item_qty?: number;
};

type Props = {
  open: boolean;
  onClose: () => void;
  doctype: string;
  name: string;
  items: Row[];
  onSaved: () => void;
};

function signature(items: Row[]): string {
  return items.map((row) => [row.name, row.qty, row.rate, row.fg_item, row.fg_item_qty, row.warehouse].join("|")).join(";");
}

export default function UpdateItems({ open, onClose, doctype, name, items, onSaved }: Props) {
  const gated = doctype === "Sales Order" || doctype === "Purchase Order";
  const allowed = useFrappeGetCall<{ message: { allowed?: number } }>(
    METHOD.canUpdateItems,
    { doctype, name },
    open && gated ? `can-update-${doctype}-${name}` : null,
  );
  const call = useFrappePostCall(METHOD.updateItems);
  const [rows, setRows] = useState<Row[]>(() => items.map((row) => ({ ...row })));
  const [error, setError] = useState<unknown>(null);
  const itemKey = signature(items);

  useEffect(() => {
    if (!open) return;
    setRows(items.map((row) => ({ ...row })));
    setError(null);
    // itemKey changes only when the saved rows change, so a keystroke does not reset the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, itemKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !call.loading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, call.loading, onClose]);

  if (!open) return null;
  if (gated && allowed.data?.message?.allowed === 0) return null;

  function patch(index: number, next: Partial<Row>) {
    setRows((current) => current.map((item, i) => (i === index ? { ...item, ...next } : item)));
  }

  async function save() {
    setError(null);
    try {
      await call.call({
        doctype,
        name,
        items: rows
          .filter((row) => row.item_code)
          .map((row) => ({
            docname: row.name,
            item_code: row.item_code,
            qty: Number(row.qty) || 0,
            rate: Number(row.rate) || 0,
            uom: row.uom,
            conversion_factor: row.conversion_factor,
            description: row.description,
            delivery_date: row.delivery_date,
            schedule_date: row.schedule_date,
            warehouse: row.warehouse,
            fg_item: row.fg_item,
            fg_item_qty: row.fg_item_qty,
          })),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    }
  }

  return createPortal(
    <div className="msgdlg-back" onMouseDown={() => { if (!call.loading) onClose(); }}>
      <div
        className="msgdlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-items-title"
        style={{ maxWidth: 720, width: "min(720px, calc(100% - 32px))" }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="msgdlg-head">
          <h2 id="update-items-title">{t("upd.title")}</h2>
          <button type="button" className="msgdlg-x" aria-label={t("m.close")} disabled={call.loading} onClick={onClose}>
            ×
          </button>
        </div>
        <div className="msgdlg-body">
          {error ? <ErrorBox error={error} heading={false} /> : null}
          {allowed.error ? <ErrorBox error={allowed.error} heading={false} /> : null}
          {rows.map((row, index) => (
            <div key={row.name || index} className="grid3" style={{ marginBottom: 8 }}>
              {row.name ? (
                <span className="ctl readonly">{row.item_code}</span>
              ) : (
                <LinkField doctype="Item" value={row.item_code || ""} filters={itemPickerFilters(undefined, doctype === "Purchase Order" || doctype === "Supplier Quotation" ? "buying" : "selling")} onChange={(item) => patch(index, { item_code: item })} />
              )}
              <input className="ctl" type="number" aria-label={t("common.quantity")} value={row.qty ?? ""}
                onChange={(event) => patch(index, { qty: Number(event.target.value) })} />
              <input className="ctl" type="number" aria-label={t("upd.rate")} value={row.rate ?? ""}
                onChange={(event) => patch(index, { rate: Number(event.target.value) })} />
              <button type="button" className="btn quiet" aria-label={t("common.remove")} onClick={() => setRows((current) => current.filter((_, i) => i !== index))}>
                {t("soc.discard")}
              </button>
            </div>
          ))}
          <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
            <button type="button" className="btn ghost" onClick={() => setRows((current) => [...current, { item_code: "", qty: 1, rate: 0 }])}>
              {t("mr.addLine")}
            </button>
            <button type="button" className="btn ghost" disabled={call.loading} onClick={onClose}>
              {t("m.close")}
            </button>
            <button type="button" className="btn" disabled={call.loading} onClick={() => void save()}>
              {call.loading ? t("soc.saving") : t("upd.update")}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
