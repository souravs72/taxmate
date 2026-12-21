import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";

import { useSWRConfig } from "swr";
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
import PartyAddressContact from "../../components/PartyAddressContact";
import { customerAdmin, copyCustomerUrl } from "./customerAdmin";
import { useSession } from "../../lib/session";

import { canWrite } from "../../lib/roles";
import LinkField from "../../components/LinkField";
import { changeCustomer, customerTabs } from "./customer";
import { Overview, CustomerItems } from "./CustomerPanels";

import { useDocLayout } from "../../lib/docLayout";
import { shown } from "../../components/DeskTabPanel";
import CustomerActivity, { type Activity } from "./CustomerActivity";
import "./customer.css";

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

type Row = Record<string, unknown>;
type Group = { accounts?: Row[]; credit_limits?: Row[]; payment_terms?: string; default_price_list?: string };
type Defaults = {
  admin: boolean;
  attach_pdf: boolean;
  developer: boolean;
  series: boolean;
  series_new_only: boolean;
  create: string[];
  customer_group?: string;
  territory?: string;
  default_price_list?: string;
  can_link?: boolean;
  currency?: string;
};

export default function CustomerForm() {
  const { name = "new" } = useParams();
  return <CustomerEditor key={name} name={name} />;
}

function CustomerEditor({ name }: { name: string }) {
  const session = useSession();
  const {
    isNew,
    existing,
    values,
    seed,
    setValues,
    save: saveDoc,
    busy,
    saveError,
    setSaveError,
  } = useDeskForm(DT.customer, name);
  const activity = useFrappeGetCall<{ message: Activity }>(
    METHOD.customerActivity,
    { name },
    isNew ? null : `customer-activity-${name}`
  );
  const permissions = activity.data?.message.permissions;

  const [panel, setPanel] = useState(true);
  const [mode, setMode] = useState("comment");
  const [selectedTab, selectTab] = useState("");
  const jump = useRef<HTMLSelectElement>(null);
  const layout = useDocLayout(DT.customer);
  const saving = useRef(false);
  const undo = useRef<Row[]>([]);
  const redo = useRef<Row[]>([]);
  const { mutate } = useSWRConfig();
  const pdf = useFrappePostCall(METHOD.customerAttachPdf);
  const rename = useFrappePostCall<{ message: string }>(METHOD.customerRename);
  const remove = useFrappePostCall(METHOD.delete);
  const nav = useNavigate();
  const location = useLocation();
  const qid = useId();
  const defaults = useFrappeGetCall<{ message: Defaults }>(
    METHOD.customerDefaults,
    {},
    `customer-defaults-${session.company}`
  );
  const duplicate = useFrappeGetCall<{ message: Row }>(
    METHOD.customerDuplicate,
    { name: location.state?.copy },
    isNew && location.state?.copy ? `customer-copy-${location.state.copy}` : null
  );
  const settings = defaults.data?.message;
  const canCreate = (dt: string) => canWrite(session) && !!settings?.create.includes(dt);
  const writable = isNew ? canCreate(DT.customer) : canWrite(session) && !!permissions?.write;
  const links = useFrappeGetCall<{
    message: { addresses: { name: string; display: string }[]; contacts: { name: string }[] };
  }>(METHOD.partyAddressContact, { doctype: DT.customer, name }, isNew ? null : `party-links-Customer-${name}`);
  const [showLink, setShowLink] = useState(false);
  const [supplier, setSupplier] = useState("");
  const link = useFrappePostCall(METHOD.customerLinkSupplier);
  const card = useFrappePostCall(METHOD.customerChangeLink);
  const groupName = String(values.customer_group || "");
  const group = useDoc<Group>(DT.customerGroup, groupName, groupName ? `customer-group-${groupName}` : null);
  const partner = String(values.default_sales_partner || "");
  const commission = useFrappeGetCall<{ message: number }>(
    METHOD.customerCommission,
    { partner },
    partner && partner !== existing.data?.default_sales_partner ? `commission-${partner}` : null
  );
  useEffect(() => {
    if (commission.data && partner && partner !== existing.data?.default_sales_partner) {
      setValues((prev) =>
        prev.default_sales_partner === partner
          ? { ...prev, default_commission_rate: commission.data?.message }
          : prev
      );
    }
  }, [commission.data, partner, existing.data, setValues]);
  const quotation = useOpenMapped("/quotations");
  const makeQuote = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makeCustomerQuotation);
  const makeOpp = useFrappePostCall<{ message: Record<string, unknown> }>(METHOD.makeOpportunityFromCustomer);
  const opportunity = useOpenMapped("/opportunities");
  const [entry, setEntry] = useState<QuickEntry>(EMPTY_ENTRY);
  const [savedNotice, setSavedNotice] = useState(!!(location.state as { saved?: boolean } | null)?.saved);

  useEffect(() => {
    if (isNew && !duplicate.isLoading && settings)
      seed({
        ...duplicate.data?.message,
        custom_company: session.company,
        customer_type: duplicate.data?.message.customer_type || "Company",
        customer_group: duplicate.data?.message.customer_group || settings?.customer_group,
        territory: duplicate.data?.message.territory || settings?.territory,
        default_price_list: duplicate.data?.message.default_price_list || settings?.default_price_list,
      });
  }, [isNew, seed, session.company, settings, duplicate.data, duplicate.isLoading]);

  function setField(key: string, value: unknown) {
    if ((values[key] ?? "") === value) return;
    undo.current = [...undo.current.slice(-49), values];
    redo.current = [];
    setSavedNotice(false);
    setValues((prev) => {
      const next = changeCustomer(prev, key, value);
      if (key === "customer_primary_address" && value) {
        next.primary_address = links.data?.message.addresses.find((a) => a.name === value)?.display || "";
      }
      return next;
    });
  }

  async function save(extra: Row = {}) {
    if (busy || card.loading || !writable || !ready || saving.current) return;
    saving.current = true;
    setSavedNotice(false);
    try {
      const saved = await saveDoc(
        isNew
          ? {
              ...(hasAddress
                ? { ...entry, country: UAE }
                : { email_id: entry.email_id, mobile_no: entry.mobile_no }),
            }
          : { ...extra, modified: values.modified }
      );
      if (isNew)
        nav(`/customers/${encodeURIComponent(String(saved.name))}`, { replace: true, state: { saved: true } });
      else {
        undo.current = [];
        redo.current = [];
        setSavedNotice(true);
        await Promise.all([existing.mutate(), activity.mutate()]);
      }
    } catch {
      /* useDeskForm displays the server validation message. */
    } finally {
      saving.current = false;
    }
  }

  function applyGroup() {
    const g = group.data;
    if (!g || !window.confirm(t("cust.replace"))) return;
    const rows = (data: Row[] = []) => data.filter((row) => row.company === session.company);
    // Updating one company's defaults must not drop existing rows for other companies.
    const other = (key: string) =>
      ((values[key] as Row[] | undefined) ?? []).filter((row) => row.company !== session.company);
    void save({
      accounts: [
        ...other("accounts"),
        ...rows(g.accounts).map(({ company, account, advance_account }) => ({
          company,
          account,
          advance_account,
        })),
      ],
      credit_limits: [
        ...other("credit_limits"),
        ...rows(g.credit_limits).map(
          ({ company, credit_limit, overdue_billing_threshold, bypass_credit_limit_check }) => ({
            company,
            credit_limit,
            overdue_billing_threshold,
            bypass_credit_limit_check,
          })
        ),
      ],
      default_price_list: g.default_price_list || "",
      payment_terms: g.payment_terms || "",
    });
  }

  const setEntryField = (k: keyof QuickEntry, v: string) => setEntry((e) => ({ ...e, [k]: v }));
  const hasAddress = !![entry.address_line1, entry.address_line2, entry.city, entry.state, entry.pincode].some(
    (v) => v.trim()
  );
  const trnBad = !!values.tax_id && !isValidUaeTrn(String(values.tax_id));
  const ready =
    !!String(values.customer_name || "").trim() &&
    !!values.customer_type &&
    !!values.custom_company &&
    !trnBad &&
    !commission.isLoading &&
    !commission.error &&
    (!values.is_internal_customer || !!values.represents_company) &&
    (!values.restrict_to_companies || !!(values.allowed_companies as Row[])?.length) &&
    (!hasAddress || !!(entry.address_line1.trim() && entry.city.trim() && entry.state));
  const query = `ptype=Customer&party=${encodeURIComponent(name)}`;
  const tabs = customerTabs(
    layout.tabs,
    isNew,
    String(values.default_currency || settings?.currency || ""),
    METHOD.customerLookup,
    links.data?.message.addresses.map((a) => a.name) || [],
    links.data?.message.contacts.map((c) => c.name) || [],
    !!settings?.series && (isNew || !settings.series_new_only),
    session.company || ""
  );
  function history(back: boolean) {
    const previous = (back ? undo : redo).current.pop();
    if (!previous) return;
    (back ? redo : undo).current.push(values);
    setValues(previous);
  }
  function openActivity(action: string) {
    setMode(action);
    setPanel(true);
    requestAnimationFrame(() => document.getElementById("customer-activity")?.scrollIntoView());
  }
  function discard() {
    return !undo.current.length || window.confirm(t("cust.unsaved"));
  }
  function openTemplates() {
    const id = isNew ? "new-customer-1" : encodeURIComponent(name);
    window.open(`/desk/customer/${id}?tm_customer_tool=templates`, "_blank", "noopener,noreferrer");
  }
  const jumpAction = { key: "jump", label: t("cust.jump"), onClick: () => jump.current?.focus() };
  const menu = [
    ...(!isNew
      ? [
          {
            key: "print",
            label: t("inv.print"),
            hidden: !permissions?.print,
            onClick: () => nav("/print/Customer/" + encodeURIComponent(name)),
          },
          {
            key: "attachPdf",
            label: t("cust.attachPdf"),
            hidden: !settings?.attach_pdf || !permissions?.print || !writable,
            disabled: pdf.loading || busy || !!undo.current.length,
            onClick: () => {
              if (!window.confirm(t("cust.confirmPdf"))) return;
              void pdf
                .call({ name })
                .then(() => Promise.all([mutate(`attachments-Customer-${name}`), activity.mutate()]))
                .catch(() => {
                  /* The form renders pdf.error below. */
                });
            },
          },
          { key: "toggle", label: t("cust.toggle"), onClick: () => setPanel((v) => !v) },
          {
            key: "email",
            label: t("cust.emailAction"),
            hidden: !permissions?.email,
            onClick: () => openActivity("email"),
          },
          {
            key: "rename",
            label: t("cust.rename"),
            hidden: !writable,
            disabled: rename.loading,
            onClick: () => {
              if (!discard()) return;
              const next = window.prompt(t("cust.rename"), name)?.trim();
              if (next && next !== name)
                void rename
                  .call({ name, new_name: next })
                  .then((res) => nav("/customers/" + encodeURIComponent(res.message), { replace: true }))
                  .catch(setSaveError);
            },
          },
          {
            key: "reload",
            label: t("cust.reload"),
            onClick: () => {
              if (discard()) window.location.reload();
            },
          },
          {
            key: "delete",
            label: t("cust.delete"),
            hidden: !writable || !permissions?.delete,
            disabled: remove.loading,
            onClick: () => {
              if (window.confirm(t("cust.confirm")))
                void remove
                  .call({ doctype: DT.customer, name })
                  .then(() => nav("/customers", { replace: true }))
                  .catch(setSaveError);
            },
          },
          {
            key: "duplicate",
            label: t("cust.duplicate"),
            hidden: !canCreate(DT.customer),
            onClick: () => {
              if (discard()) nav("/customers/new", { state: { copy: name } });
            },
          },
          {
            key: "new",
            label: t("cust.new"),
            hidden: !canCreate(DT.customer),
            onClick: () => {
              if (discard()) nav("/customers/new");
            },
          },
          jumpAction,
          { key: "links", label: t("cust.links"), onClick: () => selectTab("connections_tab") },
          {
            key: "copy",
            label: t("cust.copy"),
            onClick: () => void copyCustomerUrl().catch(setSaveError),
          },
          { key: "remind", label: t("cust.remind"), onClick: () => openActivity("remind") },
        ]
      : [jumpAction]),
    { key: "undo", label: t("cust.undo"), disabled: !undo.current.length, onClick: () => history(true) },
    { key: "redo", label: t("cust.redo"), disabled: !redo.current.length, onClick: () => history(false) },
    {
      key: "templates",
      label: t("cust.templates"),
      hidden: isNew || !settings?.admin,
      onClick: openTemplates,
    },
    ...customerAdmin(settings?.admin, settings?.developer),
  ];
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.repeat) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (
          (key === "z" || key === "y") &&
          !(event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable]"))
        ) {
          event.preventDefault();
          history(key === "z" && !event.shiftKey);
        } else if (key === "s" && !event.shiftKey) {
          event.preventDefault();
          if (ready && writable) void save();
        } else if (key === "j") {
          event.preventDefault();
          jump.current?.focus();
        } else if (key === "b" && !isNew && canCreate(DT.customer)) {
          event.preventDefault();
          if (discard()) nav("/customers/new");
        } else if (key === "e" && permissions?.email) {
          event.preventDefault();
          openActivity("email");
        } else if (event.shiftKey && key === "d" && permissions?.delete && writable) {
          event.preventDefault();
          menu.find((item) => item.key === "delete")?.onClick();
        }
      } else if (
        event.shiftKey &&
        !(
          event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]")
        )
      ) {
        if (key === "d" && !isNew && canCreate(DT.customer))
          menu.find((item) => item.key === "duplicate")?.onClick();
        if (key === "r" && !isNew) openActivity("remind");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  if (duplicate.isLoading || (!isNew && existing.isLoading)) return <Loading />;
  if (duplicate.error) return <ErrorBox error={duplicate.error} />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav("/customers")}>
            {t("nav.customers")}
          </button>
        }
        title={isNew ? t("cust.new") : String(values.customer_name || name)}
        actions={
          <>
            {!isNew && (
              <ActionMenu
                className="btn ghost customer-menu"
                label={t("supp.view")}
                items={[
                  {
                    key: "ar",
                    label: t("cust.ar"),
                    onClick: () => nav(`/reports/Accounts%20Receivable?${query}`),
                  },
                  { key: "gl", label: t("cust.ledger"), onClick: () => nav(`/reports/General%20Ledger?${query}`) },
                ]}
              />
            )}
            {!isNew && writable && (
              <ActionMenu
                className="btn ghost customer-menu"
                label={t("m.actions")}
                items={[
                  {
                    key: "group",
                    label: t("cust.group"),
                    hidden: !groupName,
                    disabled: busy || !ready || !group.data,
                    onClick: applyGroup,
                  },
                  {
                    key: "link",
                    label: t("cust.link"),
                    hidden: !settings?.can_link,
                    onClick: () => setShowLink(true),
                  },
                ]}
              />
            )}
            {!isNew && writable ? (
              <CreateMenu
                className="btn ghost customer-menu"
                items={[
                  {
                    key: "quotation",
                    hidden: !canCreate("Quotation"),
                    label: t("cust.Quotation"),
                    disabled: quotation.busy,
                    onClick: () => void quotation.open(() => makeQuote.call({ source_name: name })),
                  },
                  {
                    key: "so",
                    hidden: !canCreate("Sales Order"),
                    label: t("cust.Sales Order"),
                    onClick: () => nav("/orders/new", { state: { mapped: { customer: name } } }),
                  },
                  {
                    key: "opportunity",
                    hidden: !canCreate("Opportunity"),
                    label: t("doc.opportunity"),
                    disabled: opportunity.busy,
                    onClick: () => {
                      void opportunity.open(() => makeOpp.call({ source_name: name }));
                    },
                  },
                  {
                    key: "payment",
                    hidden: !canCreate("Payment Entry"),
                    label: t("cust.Payment Entry"),
                    onClick: () => nav(`/payments/new?type=Receive&party=${encodeURIComponent(name)}`),
                  },
                  {
                    key: "pricing",
                    hidden: !canCreate("Pricing Rule"),
                    label: t("cust.pricing"),
                    onClick: () => nav("/pricing-rules/new", { state: { customer: name } }),
                  },
                  {
                    key: "bank",
                    hidden: !canCreate("Bank Account"),
                    label: t("cust.bank"),
                    onClick: () => nav("/bank-accounts/new", { state: { customer: name } }),
                  },
                ]}
              />
            ) : null}
            <ActionMenu label={t("m.menu")} items={menu} className="btn ghost customer-menu" />
            {!isNew ? <DocHistory doctype={DT.customer} name={name} /> : null}
            <button type="button" className="btn ghost" onClick={() => nav("/customers")}>
              {t("soc.discard")}
            </button>
            {isNew && settings?.admin && (
              <button type="button" className="btn ghost" onClick={openTemplates}>
                {t("cust.templates")}
              </button>
            )}
            {writable && (
              <button
                type="button"
                className="btn"
                disabled={card.loading || busy || !ready}
                onClick={() => void save()}
              >
                {busy ? t("soc.saving") : t("form.save")}
              </button>
            )}
          </>
        }
      />

      <select
        ref={jump}
        className="ctl customer-jump"
        aria-label={t("cust.jump")}
        defaultValue=""
        onChange={(e) => {
          const [tab, field] = e.target.value.split(":");
          selectTab(tab);
          e.target.value = "";
          requestAnimationFrame(() => {
            const control = document.querySelector<HTMLElement>(
              `.customer-form [data-fieldname="${CSS.escape(field)}"]`
            );
            const details = control?.closest("details");
            if (details) details.open = true;
            if (control && !control.querySelector("input,select,textarea,button")) control.tabIndex = -1;
            control?.scrollIntoView({ block: "center" });
            (control?.querySelector<HTMLElement>("input,select,textarea,button") ?? control)?.focus({
              preventScroll: true,
            });
          });
        }}
      >
        <option disabled value="">
          {t("cust.jump")}
        </option>
        {tabs.map((tab) => (
          <optgroup key={tab.id} label={tab.label}>
            {tab.sections
              ?.flatMap((section) => section.columns.flat())
              .filter((f) => shown(f, values))
              .map((f) => (
                <option value={tab.id + ":" + f.fieldname} key={f.fieldname}>
                  {f.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <DocTabShell
        doctype={DT.customer}
        name={isNew ? "" : name}
        doc={values}
        onChange={setField}
        disabled={!writable || busy}
        transformTabs={() => tabs}
        selectedTab={selectedTab}
        onTab={selectTab}
        tabPanels={
          isNew
            ? undefined
            : {
                overview_tab: (
                  <Overview name={name}>
                    {canCreate("Quotation") && (
                      <button
                        type="button"
                        className="btn ghost"
                        disabled={quotation.busy}
                        onClick={() => void quotation.open(() => makeQuote.call({ source_name: name }))}
                      >
                        {t("cust.newQuote")}
                      </button>
                    )}
                    {canCreate("Sales Order") && (
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => nav("/orders/new", { state: { mapped: { customer: name } } })}
                      >
                        {t("cust.newOrder")}
                      </button>
                    )}
                  </Overview>
                ),
                items_tab: <CustomerItems name={name} />,
                contact_and_address_tab: (
                  <PartyAddressContact
                    canCreate={canCreate}
                    doctype={DT.customer}
                    name={name}
                    busy={card.loading || busy}
                    changeLink={
                      !writable
                        ? undefined
                        : async (doctype, target, action) => {
                            if (
                              !discard() ||
                              (action === "unlink" &&
                                !window.confirm(t("cust.unlink") + " " + target + " · " + name + "?"))
                            )
                              return;
                            try {
                              await card.call({ name, doctype, target, action, modified: values.modified });
                              undo.current = [];
                              redo.current = [];
                              await Promise.all([existing.mutate(), links.mutate(), activity.mutate()]);
                              setSavedNotice(true);
                            } catch (e) {
                              setSaveError(e);
                            }
                          }
                    }
                  />
                ),
              }
        }
        after={
          isNew && writable ? (
            <Card title={t("supp.primaryAddressContact")} hint={t("cust.quick")}>
              <div className="grid2">
                <Field label={t("cust.line")} htmlFor={`${qid}-l1`}>
                  <input
                    id={`${qid}-l1`}
                    className="ctl"
                    autoComplete="address-line1"
                    value={entry.address_line1}
                    onChange={(e) => setEntryField("address_line1", e.target.value)}
                  />
                </Field>
                <Field label={t("supp.line2")} htmlFor={`${qid}-l2`}>
                  <input
                    id={`${qid}-l2`}
                    className="ctl"
                    autoComplete="address-line2"
                    value={entry.address_line2}
                    onChange={(e) => setEntryField("address_line2", e.target.value)}
                  />
                </Field>
                <Field label={t("cust.col.city")} required={hasAddress} htmlFor={`${qid}-city`}>
                  <input
                    id={`${qid}-city`}
                    className="ctl"
                    autoComplete="address-level2"
                    value={entry.city}
                    onChange={(e) => setEntryField("city", e.target.value)}
                  />
                </Field>
                <Field label={t("f.emirate")} required={hasAddress} htmlFor={`${qid}-emirate`}>
                  <select
                    id={`${qid}-emirate`}
                    className="ctl"
                    value={entry.state}
                    onChange={(e) => setEntryField("state", e.target.value)}
                  >
                    <option value="" />
                    {UAE_EMIRATES.map((e) => (
                      <option key={e} value={e}>
                        {e}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("supp.pincode")} htmlFor={`${qid}-pin`}>
                  <input
                    id={`${qid}-pin`}
                    className="ctl"
                    autoComplete="postal-code"
                    value={entry.pincode}
                    onChange={(e) => setEntryField("pincode", e.target.value)}
                  />
                </Field>
                <Field label={t("cust.email")} htmlFor={`${qid}-email`}>
                  <input
                    id={`${qid}-email`}
                    className="ctl"
                    type="email"
                    autoComplete="email"
                    value={entry.email_id}
                    onChange={(e) => setEntryField("email_id", e.target.value)}
                  />
                </Field>
                <Field label={t("supp.mobile")} htmlFor={`${qid}-mobile`}>
                  <input
                    id={`${qid}-mobile`}
                    className="ctl"
                    type="tel"
                    autoComplete="tel"
                    value={entry.mobile_no}
                    onChange={(e) => setEntryField("mobile_no", e.target.value)}
                  />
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
        {showLink && (
          <Card title={t("cust.link")}>
            <Field label={t("nav.suppliers")} htmlFor={qid}>
              <LinkField id={qid} doctype={DT.supplier} value={supplier} onChange={setSupplier} />
            </Field>
            <button type="button" className="btn ghost" onClick={() => setShowLink(false)}>
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={!supplier || link.loading}
              onClick={() => {
                void link
                  .call({ name, supplier })
                  .then(() => {
                    setShowLink(false);
                    setSavedNotice(true);
                  })
                  .catch(setSaveError);
              }}
            >
              {t("cust.link")}
            </button>
          </Card>
        )}
        {trnBad && <p role="alert">{t("cust.trnInvalid")}</p>}
        {[
          saveError,
          pdf.error,
          opportunity.error,
          quotation.error,
          defaults.error,
          group.error,
          commission.error,
          activity.error,
          layout.error,
        ]
          .filter(Boolean)
          .map((error, i) => (
            <ErrorBox key={i} error={error} />
          ))}
      </DocTabShell>
      {panel && activity.data && (
        <CustomerActivity
          canEvent={canCreate("Event")}
          key={mode}
          data={activity.data.message}
          name={name}
          refresh={activity.mutate}
          mode={mode}
          setMode={setMode}
          email={String(values.email_id || "")}
        />
      )}
    </>
  );
}
