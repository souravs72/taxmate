/**
 * Quotation detail. Importers: App.tsx.
 * API: taxmate.api.resource.get; taxmate.api.quotation.make_sales_order; workflow submit/cancel.
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams } from "react-router-dom";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";

import { DT, METHOD } from "../../lib/frappe";
import { useDoc } from "../../lib/resource";
import { useSession } from "../../lib/session";
import { canCancelSales, canSubmitSales, canWrite } from "../../lib/roles";
import { date, money, qty } from "../../lib/format";
import { t, tStatus } from "../../i18n/strings";
import { TxnTotals } from "../../components/txnFields";
import { productDiscountTotal, readDiscountBasis } from "../../lib/txn";
import { Card, ErrorBox, Loading, PageHead, Pill, ReadRow } from "../../components/ui";
import { FormLayout } from "../../components/form";
import DetailActions from "../../components/DetailActions";
import DocTabShell from "../../components/DocTabShell";
import UpdateItems from "../../components/UpdateItems";
import LinkField from "../../components/LinkField";
import LineItems, { type LineField } from "../../components/LineItems";
import { useDeleteDraftAction } from "../../lib/useDraftDelete";
import { PrintLangButtons } from "../../components/PrintLangButtons";
import { isNative } from "../../mobile/platform";

type Line = { item_code?: string; item_name?: string; qty?: number; uom?: string; rate?: number; amount?: number; price_list_rate?: number; discount_percentage?: number; discount_amount?: number; };
type Doc = {
  name: string; party_name?: string; customer_name?: string; transaction_date?: string;
  valid_till?: string; status?: string; total?: number; grand_total?: number; net_total?: number;
  discount_amount?: number; additional_discount_percentage?: number; apply_discount_on?: string;
  total_taxes_and_charges?: number; vat_emirate?: string; docstatus?: number; items?: Line[];
  rounding_adjustment?: number; rounded_total?: number; currency?: string;
};

function quotPill(status?: string): string {
  if (status === "Cancelled") return "p-cxl";
  if (status === "Ordered") return "p-done";
  if (status === "Open") return "p-open";
  return "p-draft";
}

export default function QuotationDetail() {
  const { name = "" } = useParams();
  const deleteAction = useDeleteDraftAction({ doctype: DT.quotation, name, listPath: "/quotations" });
  const nav = useNavigate();
  const session = useSession();
  const { data, error, isLoading, mutate } = useDoc<Doc>(DT.quotation, name);
  const submitCall = useFrappePostCall(METHOD.submit);
  const cancelCall = useFrappePostCall(METHOD.cancel);
  const amendCall = useFrappePostCall<{ message: { name: string } }>(METHOD.amend);
  const makeSO = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makeQuotationSO);
  const [mapBusy, setMapBusy] = useState(false);
  const [mapError, setMapError] = useState<unknown>(null);
  const [askLost, setAskLost] = useState(false);
  const [askUpdate, setAskUpdate] = useState(false);
  const declareLost = useFrappePostCall(METHOD.declareQuotationLost);
  const orderAllowed = useFrappeGetCall<{ message: { allowed?: number } }>(
    METHOD.quotationSalesOrderAllowed,
    { name },
    name ? `quot-can-order-${name}` : null,
  );
  const canSubmit = canSubmitSales(session.roles, "Quotation");
  const canCancel = canCancelSales(session.roles);

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  const draft = data.docstatus === 0;
  const submitted = data.docstatus === 1;
  const canOrder = submitted && data.status !== "Lost" && data.status !== "Ordered"
    && orderAllowed.data?.message?.allowed === 1;

  // Delivery Date is mandatory on Sales Order, not Quotation. Open the SO
  // form with the mapped draft (same pattern as Material Request → PO) so
  // the operator can confirm or change the date without amending the Quotation.
  async function createSO() {
    setMapBusy(true); setMapError(null);
    try {
      const res = await makeSO.call({ source_name: name });
      const mapped = res?.message;
      if (!mapped) throw new Error(t("txn.mapEmpty"));
      const body: Record<string, unknown> = { ...mapped };
      delete body.name;
      delete body.doctype;
      delete body.__islocal;
      delete body.__unsaved;
      nav("/orders/new", { state: { mapped: body } });
    } catch (err) {
      setMapError(err);
    } finally {
      setMapBusy(false);
    }
  }

  return (
    <>
      <PageHead
        eyebrow={<button type="button" className="btn quiet" onClick={() => nav("/quotations")}>{t("nav.quotations")}</button>}
        title={data.customer_name || data.party_name || data.name}
        actions={
          <DetailActions
            doctype={DT.quotation}
            name={name}
            draft={draft}
            submitted={submitted}
            cancelled={data.docstatus === 2}
            canSubmit={canSubmit}
            canCancel={canCancel}
            canWrite={canWrite(session)}
            busy={submitCall.loading || cancelCall.loading || amendCall.loading || mapBusy || deleteAction.loading}
            onEdit={() => nav(`/quotations/${encodeURIComponent(name)}/edit`)}
            onSubmit={() => void submitCall.call({ doc: { doctype: DT.quotation, name } }).then(() => mutate())}
            onDelete={deleteAction.onDelete}
            onCancel={() => void cancelCall.call({ doctype: DT.quotation, name }).then(() => mutate())}
            onAmend={async () => {
              const res = await amendCall.call({ doctype: DT.quotation, name });
              const newName = res?.message?.name;
              if (newName) nav(`/quotations/${encodeURIComponent(newName)}/edit`);
              else mutate();
            }}
            create={[
              {
                key: "so",
                label: mapBusy ? t("soc.saving") : t("quot.makeSO"),
                hidden: !canOrder,
                disabled: mapBusy,
                onClick: () => { void createSO(); },
              },
            ]}
            menu={[
              {
                key: "update",
                label: t("upd.title"),
                hidden: !(canOrder && canWrite(session)),
                onClick: () => setAskUpdate(true),
              },
              {
                key: "lost",
                label: t("act.setLost"),
                hidden: !(canOrder && canWrite(session)),
                disabled: declareLost.loading,
                onClick: () => setAskLost(true),
              },
            ]}
            extra={
              <>
                {!isNative() && (
                  <PrintLangButtons doctype={DT.quotation} name={name} />
                )}
              </>
            }
          />
        }
      >
        <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
          <span className="ordno">{data.name}</span>
          <Pill cls={quotPill(data.status)}>{tStatus(data.status || "Draft")}</Pill>
        </p>
      </PageHead>

      <DocTabShell editDetails doctype={DT.quotation} name={name} doc={data as unknown as Record<string, unknown>}>

      {(submitCall.error || cancelCall.error || amendCall.error || mapError || declareLost.error || orderAllowed.error) && (
        <ErrorBox error={submitCall.error || cancelCall.error || amendCall.error || mapError || declareLost.error || orderAllowed.error} />
      )}

      <FormLayout aside={
        <Card bodyClass="cbody">
          <h2 style={{ margin: "0 0 13px", fontSize: 13.5, fontWeight: 600 }}>{t("quot.summary")}</h2>
          <TxnTotals
            currency={data.currency || session.currency || "AED"}
            itemsTotal={data.total}
            productDiscount={productDiscountTotal(data.items ?? [])}
            orderDiscount={data.discount_amount}
            orderDiscountPercent={data.additional_discount_percentage}
            discountOn={readDiscountBasis(data.apply_discount_on, Number(data.discount_amount) > 0)}
            net={data.net_total}
            vat={data.total_taxes_and_charges}
            grand={data.grand_total}
            roundingAdjustment={data.rounding_adjustment}
            roundedTotal={data.rounded_total}
            netLabel={t("sod.net")}
            vatLabel={t("sod.vat")}
            grandLabel={t("sod.grand")}
          />
        </Card>
      }>
        <Card>
          <div className="fg">
            <ReadRow k={t("quot.customer")} v={data.customer_name || data.party_name || "—"} />
            <ReadRow k={t("quot.date")} v={date(data.transaction_date)} />
            <ReadRow k={t("quot.validTill")} v={date(data.valid_till)} />
            <ReadRow k={t("f.emirate")} v={data.vat_emirate || "—"} />
          </div>
        </Card>
        {askUpdate ? (
          <UpdateItems
            open
            onClose={() => setAskUpdate(false)}
            doctype={DT.quotation}
            name={name}
            items={data.items ?? []}
            onSaved={() => void mutate()}
          />
        ) : null}
        <Card title={t("inv.lines")}>
          {/* The quoted lines, read-only — the quotation is edited on its own
              form. collapse={false} keeps the rate on the card. */}
          <LineItems<Line>
            rows={data.items ?? []}
            showIndex
            collapse={false}
            fields={[
              {
                key: "item", label: t("soc.pickItem"), slot: "title",
                render: (l) => <><div className="icode">{l.item_code}</div><div className="iname">{l.item_name}</div></>,
              },
              {
                key: "qty", label: t("sod.col.qty"), slot: "primary", numeric: true,
                render: (l) => <>{qty(l.qty)}<div style={{ fontSize: 11, color: "var(--faint)" }}>{l.uom}</div></>,
              },
              {
                key: "rate", label: t("sod.col.rate"), numeric: true,
                render: (l) => <><span className="cur">{data.currency || session.currency || "AED"}</span> {money(l.rate)}</>,
              },
              {
                key: "amount", label: t("sod.col.amount"), slot: "primary", numeric: true,
                td: { fontWeight: 600 },
                render: (l) => <><span className="cur">{data.currency || session.currency || "AED"}</span> {money(l.amount)}</>,
              },
            ] as LineField<Line>[]}
          />
        </Card>
      </FormLayout>
      </DocTabShell>
      {askLost ? (
        <LostQuotationDialog
          busy={declareLost.loading}
          onClose={() => setAskLost(false)}
          onConfirm={async (lostReason, detailedReason) => {
            try {
              await declareLost.call({
                name,
                lost_reason: lostReason,
                detailed_reason: detailedReason || undefined,
              });
              setAskLost(false);
              await mutate();
            } catch {
              /* declareLost.error is shown on the page */
            }
          }}
        />
      ) : null}
    </>
  );
}

function LostQuotationDialog({
  busy,
  onClose,
  onConfirm,
}: {
  busy: boolean;
  onClose: () => void;
  onConfirm: (lostReason: string, detailedReason: string) => Promise<void>;
}) {
  const [lostReason, setLostReason] = useState("");
  const [detailed, setDetailed] = useState("");
  return createPortal(
    <div className="msgdlg-back" onMouseDown={() => { if (!busy) onClose(); }}>
      <div
        className="msgdlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lost-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="msgdlg-head">
          <h2 id="lost-title">{t("act.setLost")}</h2>
          <button type="button" className="msgdlg-x" aria-label={t("m.close")} disabled={busy} onClick={onClose}>×</button>
        </div>
        <form
          className="msgdlg-body"
          onSubmit={(event) => {
            event.preventDefault();
            if (!lostReason.trim() || busy) return;
            void onConfirm(lostReason.trim(), detailed.trim());
          }}
        >
          <label style={{ display: "grid", gap: 6 }}>
            <span>{t("txn.chooseReason")}</span>
            <LinkField doctype="Quotation Lost Reason" value={lostReason} onChange={setLostReason} />
          </label>
          <label style={{ display: "grid", gap: 6, marginTop: 12 }}>
            <span>{t("act.detailedReason")}</span>
            <textarea className="ctl" rows={3} value={detailed} onChange={(event) => setDetailed(event.target.value)} />
          </label>
          <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
            <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>{t("m.close")}</button>
            <button type="submit" className="btn" disabled={busy || !lostReason.trim()}>
              {busy ? t("soc.saving") : t("act.declareLost")}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
