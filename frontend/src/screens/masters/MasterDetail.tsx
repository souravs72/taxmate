import { groupReliefFields } from "../../lib/uaeRegisters";
import { DocumentMeta, RegisterBack } from "../../components/UaeDocument";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import { useUaeSetup } from "../../components/UaeWorkspace";
import { DT, METHOD } from "../../lib/frappe";
import { getLang } from "../../lib/i18n";
import { useListViewSpec } from "../../lib/listMeta";
import { useState, useEffect } from "react";
import { date, money } from "../../lib/format";
import { canEditCompanyAccounts } from "../../lib/roles";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useDocList } from "../../lib/resource";
import { useDeskForm } from "../../lib/deskForm";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t, tStatus } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import { statusClass } from "../../components/DocList";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

interface MasterDetailProps {
  doctype: string;
  routeBase: string;
  title: string;
}

export default function MasterDetail({ doctype, routeBase, title }: MasterDetailProps) {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const session = useSession();
  const { spec } = useListViewSpec(doctype);

  const { isNew, existing, values, seed, setValues, setField, save, busy, saveError } = useDeskForm(doctype, name);
  const [params] = useSearchParams();
  useEffect(() => {
    if (isNew && doctype === "Item Price") {
      seed({ item_code: params.get("item_code"), uom: params.get("uom") });
    }
  }, [doctype, isNew, params, seed]);
  const uae = doctype.startsWith("UAE ");
  const setup = useUaeSetup();
  const ctDefaults=useFrappeGetCall<{message:Record<string,string>}>("taxmate.api.uae_setup.filing_defaults",{company:session.company},
    doctype===DT.ctFiling && isNew && session.company ? "ct-period-"+session.company : null, {revalidateOnFocus:false});
  useEffect(()=>{
    const period=ctDefaults.data?.message;
    if(period?.period_start && !values.period_start && !values.period_end && isNew && doctype===DT.ctFiling)
      seed(period);
  },[ctDefaults.data,seed,doctype,isNew,values.period_start,values.period_end]);
  const submit = useFrappePostCall(METHOD.submit);
  const [isEditing, setIsEditing] = useState(() => uae && window.location.pathname.endsWith("/edit"));
  const sales = doctype === DT.uaeBadDebt;
  const purchase = doctype === DT.uaeCustoms;
  const invoice = sales || purchase ? String(values[sales ? "sales_invoice" : "purchase_invoice"] || "") : "";
  const compare = invoice && session.company && canEditCompanyAccounts(session);
  const source = useDocList<{
    name: string; company: string; due_date?: string; posting_date: string;
    customer_name?: string; supplier_name?: string; grand_total?: number; currency?: string;
  }>(sales ? DT.salesInvoice : DT.purchaseInvoice, {
    fields: ["name", "company", "posting_date", "due_date", sales ? "customer_name" : "supplier_name", "grand_total", "currency"],
    filters: [["company", "=", session.company || ""], ["name", "=", invoice], ["docstatus", "=", 1]],
    limit: 1,
  }, compare ? undefined : null);
  const linked = source.data?.find(row => row.name === invoice && row.company === session.company);
  const ar = getLang() === "ar";
  useEffect(() => {
    if (isNew && sales && linked?.due_date) seed({due_date: linked.due_date});
  }, [isNew, sales, linked, seed]);
  const group = doctype === DT.uaeVatGroup;
  const scope = group ? "representative_company" : "company";
  const authority = setup?.uae_licence_authority;
  useEffect(() => {
    if (!uae || !isNew || !session.company) return;
    const patch: Record<string,unknown> = {[scope]:session.company};
    if (group) patch.members = [{company:session.company, is_representative:1}];
    if (doctype===DT.uaeRelatedParty) patch.party_type="Customer";
    if (authority && (doctype===DT.esrFiling || doctype===DT.uboRegister)
      && ["DED (Dubai)","ADGM","DIFC","RAKEZ","DMCC","JAFZA","Ministry of Economy","Other"].includes(authority))
      patch.licence_authority = authority;
    seed(patch);
  }, [uae,isNew,scope,session.company,group,authority,doctype,seed]);
  const writable = doctype !== DT.eInvoiceLog && canWrite(session) && !!spec?.permissions?.[isNew ? "create" : "write"]
    && !Number(values.docstatus);
  const editing = writable && (isNew || isEditing);

  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const singular = uae && getLang()==="ar" ? title : ({
    [DT.ctFiling]:"Corporate Tax return", [DT.esrFiling]:"historical ESR filing",
    [DT.uaeRelatedParty]:"related party", [DT.uaeVatGroup]:"VAT group",
    [DT.uaeCustoms]:"customs declaration", [DT.uaeBadDebt]:"bad debt claim",
    [DT.uaeCapitalGoods]:"capital goods adjustment",
  } as Record<string,string>)[doctype] || (uae ? title : doctype);
  const reference = uae && (values.declaration_number || values.sales_invoice || values.party ||
    values.reference_name || values.group_trn ||
    (values.financial_year_start && values.financial_year_end &&
      date(String(values.financial_year_start)) + " – " + date(String(values.financial_year_end))) ||
    (values.period_start && values.period_end && date(String(values.period_start)) + " – " + date(String(values.period_end))));
  const displayTitle = (
    reference ||
    values.employee_name ||
    values.title ||
    values.department_name ||
    values.designation_name ||
    values.branch ||
    values.salary_component ||
    values.agent_name ||
    values.name ||
    name
  ) as string;

  async function onSave() {
    if (!editing || busy) return;
    try {
      const doc = await save();
      if (uae && !isNew) {
        setValues(doc);
        await existing.mutate({message: doc}, false);
      }
      setIsEditing(false);
      nav(`${doctype === "Item Price" ? "/item-prices" : routeBase}/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError displayed via ErrorBox */
    }
  }

  const canSubmit = uae && !isNew && !editing && writable && !!spec?.is_submittable && !!spec.permissions?.submit;
  const status = values.status ? String(values.status) : null;
  const isActive = values.is_active != null ? String(values.is_active) : null;
  const isDisabled = values.disabled != null ? Number(values.disabled) : null;

  return (
    <>
      <PageHead
        eyebrow={uae ? <RegisterBack to={routeBase} label={title} /> :
          <button type="button" className="btn quiet" onClick={() => nav(routeBase)}>
            {title}
          </button>
        }
        title={isNew ? `${t("list.new")} ${singular}` : displayTitle}
        actions={
          <>
            {!isNew && <DocHistory doctype={doctype} name={name} />}
            {canSubmit && (
              <button type="button" className="btn" disabled={submit.loading} onClick={async () => {
                if (!window.confirm(getLang()==="ar" ? "تأكيد اعتماد السجل داخلياً؟ لن يُرسل إلى الهيئة." :
                  "Submit this record in TaxMate? This locks the draft and does not send it to the authority.")) return;
                try {
                  await submit.call({doc:{doctype,name,modified:values.modified}});
                  await existing.mutate();
                } catch { /* The request error is displayed below. */ }
              }}>{t("inv.submit")}</button>
            )}
            {editing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav(routeBase);
                    else { setValues({ ...existing.data }); setIsEditing(false); }
                  }}
                >
                  {t("soc.discard")}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || (uae && !values[scope])}
                  onClick={() => void onSave()}
                >
                  {busy ? t("soc.saving") : t("form.save")}
                </button>
              </>
            ) : writable ? (
              <button
                type="button"
                className={canSubmit ? "btn ghost" : "btn"}
                disabled={submit.loading}
                onClick={() => setIsEditing(true)}
              >
                {t("form.edit")}
              </button>
            ) : null}
          </>
        }
      >
        {!isNew && (uae ? (
          <DocumentMeta name={displayTitle !== name ? name : undefined}>
            {status ? <Pill cls={statusClass(status)}>{status}</Pill> :
              spec?.is_submittable && values.docstatus != null ?
                <Pill cls={Number(values.docstatus) === 0 ? "p-draft" : "p-flat"}>
                  {tStatus(["Draft", "Submitted", "Cancelled"][Number(values.docstatus)])}
                </Pill> : null}
            {values[scope] && values[scope] !== displayTitle ? <span>{String(values[scope])}</span> : null}
          </DocumentMeta>
        ) : (
          <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
            <span className="ordno">{name}</span>
            {status && <Pill cls={statusClass(status)}>{status}</Pill>}
            {isActive && (
              <Pill cls={isActive === "Yes" ? "p-done" : "p-cxl"}>
                {isActive === "Yes" ? t("list.yes") || "Active" : t("list.no") || "Inactive"}
              </Pill>
            )}
            {isDisabled !== null && (
              <Pill cls={isDisabled ? "p-cxl" : "p-done"}>
                {isDisabled ? t("common.disabled") || "Disabled" : t("mop.enabled") || "Enabled"}
              </Pill>
            )}
            {values.company ? <Pill cls="p-flat">{String(values.company)}</Pill> : null}
          </p>
        ))}
      </PageHead>

      {compare && (
        <aside className="uae-source" aria-live="polite">
          {source.error || (!source.isLoading && !linked) ?
            (ar ? "تعذرت مطابقة فاتورة معتمدة لهذه الشركة." : "Could not match a submitted invoice for this company.") :
            linked ? <>
              <Link to={(sales ? "/invoices/" : "/purchase-invoices/") + encodeURIComponent(invoice)}
                target="_blank" rel="noopener noreferrer">{invoice} ↗</Link>
              <span>{linked.customer_name || linked.supplier_name}</span>
              <span>{date(linked.posting_date)}</span>
              {linked.grand_total != null && linked.currency &&
                <strong>{ar ? "إجمالي الفاتورة" : "Invoice total"} · {linked.currency} {money(linked.grand_total)}</strong>}
            </> : (ar ? "جارٍ التحقق…" : "Checking invoice…")}
        </aside>
      )}
      <DocTabShell
        className={uae && !editing ? "uae-read" : undefined}
        transformTabs={sales ? tabs => groupReliefFields(tabs, ar) : undefined}
        doctype={doctype}
        name={isNew ? "" : name}
        doc={uae ? {...values,__taxmateScope:scope,__uaeRegister:doctype} : values}
        disabled={busy || !editing}
        onChange={editing ? (field,value) => {
          if (uae && field===scope) return;
          if (doctype===DT.uaeBadDebt && field==="sales_invoice" && value!==values.sales_invoice)
            setField("due_date","");
          if (doctype===DT.uaeRelatedParty && field==="party_type" && value!==values.party_type) setField("party","");
          setField(field,value);
        } : undefined}
      >
        {doctype===DT.esrFiling && <p className="uae-note">{getLang()==="ar"?"للسنوات المنتهية في 31 ديسمبر 2022 أو قبل ذلك.":"For financial years ending on or before 31 December 2022."}</p>}
        {source.error ? <ErrorBox error={source.error} /> : null}
        {submit.error ? <ErrorBox error={submit.error} /> : null}
        {saveError ? <ErrorBox error={saveError} /> : null}
      </DocTabShell>
    </>
  );
}
