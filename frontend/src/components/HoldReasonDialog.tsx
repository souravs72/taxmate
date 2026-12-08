/**
 * Desk asks for a hold reason only after Hold is chosen
 * (sales_order.js hold_sales_order, purchase_order.js hold_purchase_order).
 * Callers: SalesOrderDetail.tsx, PurchaseOrderDetail.tsx.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { t } from "../i18n/strings";

export default function HoldReasonDialog({
  busy,
  onClose,
  onConfirm,
}: {
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<boolean>;
}) {
  const [reason, setReason] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  onCloseRef.current = onClose;
  busyRef.current = busy;
  const note = reason.trim();

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    field.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyRef.current) onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return createPortal(
    <div className="msgdlg-back" onMouseDown={() => { if (!busy) onCloseRef.current(); }}>
      <div
        className="msgdlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hold-reason-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="msgdlg-head">
          <h2 id="hold-reason-title">{t("act.holdReason")}</h2>
          <button type="button" className="msgdlg-x" aria-label={t("m.close")} disabled={busy} onClick={onClose}>
            ×
          </button>
        </div>
        <form
          className="msgdlg-body"
          onSubmit={(event) => {
            event.preventDefault();
            if (!note || busy) return;
            void onConfirm(note);
          }}
        >
          <textarea
            ref={field}
            className="ctl"
            rows={4}
            required
            value={reason}
            aria-label={t("act.holdReason")}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
            <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>
              {t("m.close")}
            </button>
            <button type="submit" className="btn" disabled={busy || !note}>
              {busy ? t("soc.saving") : t("act.hold")}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
