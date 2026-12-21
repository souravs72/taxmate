/**
 * Supplier create/edit, laid out like Desk's Supplier form.
 * Callers: App.tsx /suppliers/new, /suppliers/:name.
 * API: taxmate.api.form_layout.get (tabs, sections, fields), resource.insert/save.
 *
 * Fields, tabs and options come from the Supplier DocType, so values the
 * server rejects (a group Supplier Group, an old "CRN" ID type) cannot be sent.
 * A new supplier's primary address and contact go on the same insert, as in
 * Desk's quick entry: ERPNext's Supplier.on_update creates both in one
 * transaction (create_primary_address / create_primary_contact).
 */
import { useEffect, useId, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import { DT, METHOD } from "../../lib/frappe";
import { isValidUaeTrn } from "../../lib/trn";
import { useOpenMapped } from "../../lib/openMapped";
import { useDeskForm } from "../../lib/deskForm";
import { useDoc } from "../../lib/resource";
import { UAE_EMIRATES } from "../../types/uae";
import { t } from "../../i18n/strings";
import { Card, ErrorBox, Field, Loading, PageHead } from "../../components/ui";
import { ActionMenu, CreateMenu } from "../../components/ActionMenu";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";
import { Overview, CustomerItems } from "../customer/CustomerPanels";
import PartyAddressContact from "../../components/PartyAddressContact";
import { useSession } from "../../lib/session";

const UAE = "United Arab Emirates";

type QuickEntry = {
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  pincode: string;
  email_id: string;
  mobile_no: string;
};

const EMPTY_ENTRY: QuickEntry = {
  address_line1: "",
  address_line2: "",
  city: "",
  state: "",
  pincode: "",
  email_id: "",
  mobile_no: "",
};

export default function SupplierForm() {
  const session = useSession();
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const qid = useId();
  const desk = useDeskForm(DT.supplier, name);
  const { isNew, existing, values, setField, seed, save: saveDoc, busy, saveError, setSaveError } = desk;

  const settings = useDoc<{ supplier_group?: string }>(DT.buyingSettings, DT.buyingSettings);
  const settingsGroup = settings.data?.supplier_group || "";
  const groupDoc = useDoc<{ is_group?: 0 | 1 }>(DT.supplierGroup, settingsGroup || undefined, settingsGroup || null, {
    isPaused: () => !settingsGroup,
  });
  const makeRfq = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makeSupplierRfq);
  const rfq = useOpenMapped("/request-for-quotations");

  const [entry, setEntry] = useState<QuickEntry>(EMPTY_ENTRY);
  const [savedNotice, setSavedNotice] = useState(!!(location.state as { saved?: boolean } | null)?.saved);

  useEffect(() => {
    if (!isNew) return;
    // ERPNext rejects a group node, so the Buying Settings default is used only when it is a leaf.
    const leafGroup = settingsGroup && groupDoc.data && !groupDoc.data.is_group ? settingsGroup : "";
    seed({
      custom_company: session.company || "",
      supplier_type: "Company",
      country: UAE,
      supplier_group: leafGroup,
    });
  }, [isNew, seed, session.company, settingsGroup, groupDoc.data]);

  const setEntryField = (k: keyof QuickEntry, v: string) => setEntry((e) => ({ ...e, [k]: v }));
  const hasAddress = !!entry.address_line1.trim();
  const taxId = String(values.tax_id || "");
  const trnBad = !!taxId && !isValidUaeTrn(taxId);
  const ready = !!String(values.supplier_name || "").trim()
    && !!values.supplier_group
    && !!(values.custom_company || session.company)
    && !trnBad
    // Desk quick entry: an address needs its city and emirate.
    && (!hasAddress || (!!entry.city.trim() && !!entry.state));

  async function save() {
    setSavedNotice(false);
    setSaveError(null);
    if (trnBad) {
      setSaveError(new Error(t("cust.trnInvalid")));
      return;
    }
    try {
      let doc: Record<string, unknown>;
      if (isNew) {
        const quick = hasAddress
          ? {
              address_line1: entry.address_line1,
              address_line2: entry.address_line2 || undefined,
              city: entry.city,
              state: entry.state,
              pincode: entry.pincode || undefined,
              country: String(values.country || UAE),
            }
          : {};
        doc = await saveDoc({
          custom_company: values.custom_company || session.company || undefined,
          ...quick,
          email_id: entry.email_id || undefined,
          mobile_no: entry.mobile_no || undefined,
        });
      } else {
        doc = await saveDoc();
      }
      const saved = String(doc.name || name);
      if (isNew) {
        nav(`/suppliers/${encodeURIComponent(saved)}`, { state: { saved: true } });
      } else {
        setSavedNotice(true);
        void existing.mutate();
      }
    } catch {
      /* saveError is set by the form hook */
    }
  }

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const title = isNew ? t("supp.new") : String(values.supplier_name || name);
  const partyQuery = `ptype=Supplier&party=${encodeURIComponent(name)}`;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/suppliers")}>{t("nav.suppliers")}</button>
        }
        title={title}
        actions={
          <>
            {!isNew ? (
              <ActionMenu
                label={t("supp.view")}
                items={[
                  {
                    key: "ledger",
                    label: t("supp.ledger"),
                    onClick: () => nav(`/reports/${encodeURIComponent("General Ledger")}?${partyQuery}`),
                  },
                  {
                    key: "payable",
                    label: t("supp.payable"),
                    onClick: () => nav(`/reports/${encodeURIComponent("Accounts Payable")}?${partyQuery}`),
                  },
                ]}
              />
            ) : null}
            {!isNew ? (
              <CreateMenu
                items={[
                  {
                    key: "po",
                    label: t("nav.purchaseOrders"),
                    onClick: () => nav("/purchase-orders/new", { state: { mapped: { supplier: name } } }),
                  },
                  {
                    key: "pi",
                    label: t("nav.purchaseInvoices"),
                    onClick: () => nav("/purchase-invoices/new", { state: { mapped: { supplier: name } } }),
                  },
                  {
                    key: "sq",
                    label: t("nav.supplierQuotations"),
                    onClick: () => nav("/supplier-quotations/new", { state: { mapped: { supplier: name } } }),
                  },
                  {
                    key: "rfq",
                    label: t("reg.ui.rfqOne"),
                    disabled: rfq.busy,
                    onClick: () => { void rfq.open(() => makeRfq.call({ supplier: name })); },
                  },
                  {
                    key: "payment",
                    label: t("sod.createPayment"),
                    onClick: () => nav(`/payments/new?type=Pay&party=${encodeURIComponent(name)}`),
                  },
                  {
                    key: "address",
                    label: t("party.newAddress"),
                    onClick: () => nav(`/addresses/new?link_doctype=Supplier&link_name=${encodeURIComponent(name)}`),
                  },
                  {
                    key: "contact",
                    label: t("party.newContact"),
                    onClick: () => nav(`/contacts/new?link_doctype=Supplier&link_name=${encodeURIComponent(name)}`),
                  },
                ]}
              />
            ) : null}
            {!isNew ? <DocHistory doctype={DT.supplier} name={name} /> : null}
            <button type="button" className="btn ghost" onClick={() => nav("/suppliers")}>{t("soc.discard")}</button>
            <button type="button" className="btn" disabled={busy || !ready} onClick={() => void save()}>
              {busy ? t("soc.saving") : t("form.save")}
            </button>
          </>
        }
      />

      <DocTabShell
        doctype={DT.supplier}
        name={isNew ? "" : name}
        doc={values}
        onChange={setField}
        tabPanels={isNew ? undefined : {
          overview_tab: <Overview name={name} supplier />,
          items_tab: <CustomerItems name={name} supplier />,
          contact_and_address_tab: <PartyAddressContact doctype={DT.supplier} name={name} />,
        }}
        after={
          isNew ? (
            <Card title={t("supp.primaryAddressContact")} hint={t("supp.primaryHint")}>
              <div className="grid2">
                <Field label={t("cust.line")} htmlFor={`${qid}-l1`}>
                  <input id={`${qid}-l1`} className="ctl" autoComplete="address-line1" value={entry.address_line1}
                    onChange={(e) => setEntryField("address_line1", e.target.value)} />
                </Field>
                <Field label={t("supp.line2")} htmlFor={`${qid}-l2`}>
                  <input id={`${qid}-l2`} className="ctl" autoComplete="address-line2" value={entry.address_line2}
                    onChange={(e) => setEntryField("address_line2", e.target.value)} />
                </Field>
                <Field label={t("cust.col.city")} required={hasAddress} htmlFor={`${qid}-city`}>
                  <input id={`${qid}-city`} className="ctl" autoComplete="address-level2" value={entry.city}
                    onChange={(e) => setEntryField("city", e.target.value)} />
                </Field>
                <Field label={t("f.emirate")} required={hasAddress} htmlFor={`${qid}-emirate`}>
                  <select id={`${qid}-emirate`} className="ctl" value={entry.state}
                    onChange={(e) => setEntryField("state", e.target.value)}>
                    <option value="" />
                    {UAE_EMIRATES.map((e) => <option key={e} value={e}>{e}</option>)}
                  </select>
                </Field>
                <Field label={t("supp.pincode")} htmlFor={`${qid}-pin`}>
                  <input id={`${qid}-pin`} className="ctl" autoComplete="postal-code" value={entry.pincode}
                    onChange={(e) => setEntryField("pincode", e.target.value)} />
                </Field>
                <Field label={t("cust.email")} htmlFor={`${qid}-email`}>
                  <input id={`${qid}-email`} className="ctl" type="email" autoComplete="email" value={entry.email_id}
                    onChange={(e) => setEntryField("email_id", e.target.value)} />
                </Field>
                <Field label={t("supp.mobile")} htmlFor={`${qid}-mobile`}>
                  <input id={`${qid}-mobile`} className="ctl" type="tel" autoComplete="tel" value={entry.mobile_no}
                    onChange={(e) => setEntryField("mobile_no", e.target.value)} />
                </Field>
              </div>
            </Card>
          ) : undefined
        }
      >
        {savedNotice ? (
          <div className="alert" role="status" style={{ background: "var(--ok-bg)" }}>
            <b>{t("form.saved")}</b>
          </div>
        ) : null}
        {(saveError || rfq.error) ? <ErrorBox error={saveError || rfq.error} /> : null}
      </DocTabShell>
    </>
  );
}
