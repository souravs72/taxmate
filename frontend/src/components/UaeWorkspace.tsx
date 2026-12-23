import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { t } from "../i18n/strings";
import type { NavEntry } from "../lib/nav";
import { FolderOpen, Settings2, ArrowUpRight } from "lucide-react";
import { useFrappeGetCall } from "frappe-react-sdk";
import { DT, METHOD } from "../lib/frappe";
import { canEditCompanyAccounts, isAppProvider } from "../lib/roles";
import { getLang } from "../lib/i18n";
import { useSession } from "../lib/session";
import { completedPeriod } from "../lib/uaePeriod";
import "./uae-workspace.css";

const guidance = new Map([
  ["vat-201", ["Reconcile the return with sales, purchases and customs records before filing in EmaraTax.", "طابق الإقرار مع المبيعات والمشتريات والسجلات الجمركية قبل تقديمه في إمارات تاكس."]],
  ["ct-filings", ["Check the registered tax period and supporting schedules before choosing reliefs.", "راجع الفترة الضريبية والجداول الداعمة قبل اختيار التسهيلات."]],
  ["esr", ["Historical filings only. Reporting ended for financial years ending after 31 December 2022.", "للسنوات السابقة فقط. أُلغي الإبلاغ للسنوات المالية المنتهية بعد 31 ديسمبر 2022."]],
  ["ubo", ["Review ownership and control, then record changes and when the registrar was notified.", "راجع الملكية والسيطرة وسجّل التغييرات وتاريخ إبلاغ المسجل."]],
  ["late-filings", ["Open a notice to check its due date and the source filing.", "افتح الإشعار لمراجعة تاريخ الاستحقاق والإقرار المرتبط."]],
  ["e-invoice-log", ["Check the provider response before retrying a failed invoice.", "راجع رد مزود الخدمة قبل إعادة إرسال الفاتورة."]],
  ["uae-related-parties", ["Link each party to its business record and document the relationship.", "اربط كل طرف بسجله التجاري ووثّق العلاقة."]],
  ["uae-vat-groups", ["Confirm the representative and each member’s effective dates against the group registration.", "راجع ممثل المجموعة وتواريخ عضوية كل شركة حسب التسجيل."]],
  ["uae-bad-debt-relief", ["Select the original sales invoice and attach evidence of the write-off and customer notification.", "اختر فاتورة البيع وأرفق إثبات الشطب وإخطار العميل."]],
  ["uae-customs-declarations", ["Match each declaration to the import documents and check the VAT amount.", "طابق البيان مع مستندات الاستيراد وتحقق من الضريبة."]],
  ["uae-capital-goods-adjustments", ["Add each asset and its actual taxable use for the adjustment period.", "أضف كل أصل ونسبة استخدامه الخاضع للضريبة خلال فترة التسوية."]],
]);

type Profile = { name: string; tax_id?: string; uae_licence_authority?: string;
  taxmate_vat_filing_frequency?: string; taxmate_vat_first_period_start?: string };
const Setup = createContext<Profile | undefined>(undefined);
export function useUaeSetup() { return useContext(Setup); }

export function canOpenRegister(path:string,session:ReturnType<typeof useSession>){
  const [,route,mode]=path.split("/");
  if(route==="tax-settings") return isAppProvider(session);
  if(!guidance.has(route)&&route!=="uae-setup") return true;
  return canEditCompanyAccounts(session) || (["esr","uae-bad-debt-relief","uae-capital-goods-adjustments","uae-customs-declarations"].includes(route) && mode!=="new" && !path.endsWith("/edit"));
}

const sources = new Map([
  ["vat-201", ["/invoices", "/purchase-invoices", "/uae-customs-declarations", "/uae-bad-debt-relief", "/uae-capital-goods-adjustments"]],
  ["ct-filings", ["/reports", "/uae-related-parties", "/payroll-entries", "/wps-salary-files"]],
  ["late-filings", ["/vat-201", "/ct-filings", "/esr"]],
  ["e-invoice-log", ["/invoices", "/incoming-invoices"]],
  ["uae-related-parties", ["/invoices", "/purchase-invoices", "/ct-filings"]],
  ["uae-vat-groups", ["/vat-201"]],
  ["uae-bad-debt-relief", ["/invoices", "/vat-201"]],
  ["uae-customs-declarations", ["/purchase-invoices", "/vat-201"]],
  ["uae-capital-goods-adjustments", ["/assets", "/purchase-invoices", "/vat-201"]],
]);

function SourceLinks({route, nav}: {route: string; nav: NavEntry[]}) {
  const links = sources.get(route)?.flatMap(path => {
    const entry = nav.find(item => item.type === "link" && item.to === path);
    return entry ? [<Link key={path} to={path}>{t(entry.key)}<ArrowUpRight size={15} aria-hidden="true" /></Link>] : [];
  });
  if (!links?.length) return null;
  const label = getLang() === "ar" ? "سجلات ذات صلة" : "Related records";
  return <nav className="uae-links" aria-label={label}><strong>{label}</strong>{links}</nav>;
}

export function UaeWorkspace({path, children, nav}: {path:string; children:ReactNode; nav:NavEntry[]}) {
  const session=useSession();
  const {company} = session;
  const route = path.split("/")[1];
  if (!canOpenRegister(path,session)) return <p role="alert">{getLang()==="ar"?"لا تملك صلاحية الوصول إلى هذا السجل.":"This register is unavailable for your role."}</p>;
  if (route==="tax-settings") return <div className="uae-work uae-settings">{children}</div>;
  if (!guidance.has(route)) return <>{children}</>;
  const list = path.replace(/\/$/, "") === "/" + route;
  return <Register key={JSON.stringify([company,path])} company={company || ""} route={route}
    list={list}>
    {children}
    {list && canEditCompanyAccounts(session) && <SourceLinks route={route} nav={nav} />}
  </Register>;
}

function Register({company,route,list,children}: {company:string;route:string;list:boolean;children:ReactNode}) {
  const query = useFrappeGetCall<{message:Profile}>(METHOD.get, {doctype:DT.company,name:company},
    company ? "company-"+company : null, {revalidateOnFocus:false});
  const profile = query.data?.message?.name===company ? query.data.message : undefined;
  return <Setup.Provider value={profile}>
    <RegisterRoute.Provider value={route}>
      <div data-register={route} className={list ? "uae-work uae-list" : "uae-work uae-document"}>
        {children}
      </div>
    </RegisterRoute.Provider>
  </Setup.Provider>;
}

const RegisterRoute = createContext("");
const emptyLabels = new Map([
  ["vat-201", ["No VAT returns to show", "لا توجد إقرارات ضريبة القيمة المضافة لعرضها"]],
  ["ct-filings", ["No Corporate Tax returns to show", "لا توجد إقرارات ضريبة الشركات لعرضها"]],
  ["esr", ["No historical filings to show", "لا توجد إقرارات سابقة لعرضها"]],
  ["ubo", ["No ownership register to show", "لا يوجد سجل للمستفيد الحقيقي لعرضه"]],
  ["late-filings", ["No late filing notices to show", "لا توجد إشعارات تأخير لعرضها"]],
  ["e-invoice-log", ["No e-invoices in the log", "لا توجد فواتير إلكترونية في السجل"]],
  ["uae-related-parties", ["No related parties to show", "لا توجد أطراف ذات علاقة لعرضها"]],
  ["uae-vat-groups", ["No VAT groups to show", "لا توجد مجموعات ضريبية لعرضها"]],
  ["uae-bad-debt-relief", ["No bad debt claims to show", "لا توجد مطالبات ديون معدومة لعرضها"]],
  ["uae-customs-declarations", ["No customs declarations to show", "لا توجد بيانات جمركية لعرضها"]],
  ["uae-capital-goods-adjustments", ["No capital goods adjustments to show", "لا توجد تسويات سلع رأسمالية لعرضها"]],
]);

export function EmptyRegister() {
  const route = useContext(RegisterRoute);
  const ar = getLang() === "ar";
  return <section className="uae-empty">
    <FolderOpen size={26} strokeWidth={1.5} aria-hidden="true" />
    <div>
      <h2>{emptyLabels.get(route)?.[ar ? 1 : 0] ?? t("list.emptyGeneric")}</h2>
      {route === "e-invoice-log" ?
        <p>{ar ? "راجع فواتير المبيعات والفواتير الواردة لهذه الشركة." : "Review sales and incoming invoices for this company."}</p> :
        route === "late-filings" ?
          <p>{ar ? "تحقق من المواعيد في الإقرارات ذات الصلة." : "Check due dates on the returns below."}</p> :
          <RegisterHint />}
    </div>
  </section>;
}

function RegisterHint() {
  const route = useContext(RegisterRoute);
  return <p>{guidance.get(route)?.[getLang() === "ar" ? 1 : 0]}</p>;
}

export function RegisterIntro({empty = false}: {empty?: boolean}) {
  const session = useSession();
  const { company } = session;
  const route = useContext(RegisterRoute);
  const profile = useUaeSetup();
  const ar = getLang() === "ar";
  if (!route) return null;
  const vat = ["vat-201","uae-vat-groups","uae-bad-debt-relief","uae-customs-declarations","uae-capital-goods-adjustments"].includes(route);
  const freq = profile?.taxmate_vat_filing_frequency;
  const licence = profile?.uae_licence_authority;
  return (
      <header className="uae-context">
        <div><strong>{company || (ar?"اختر الشركة":"Select a company")}</strong>
          {!empty && <RegisterHint />}</div>
        {profile && vat && <div><span>{ar?"رقم التسجيل الضريبي":"VAT registration"}</span><b dir="auto">{profile.tax_id || (ar?"غير مسجل في الملف":"Not recorded")}</b></div>}
        {profile && route==="vat-201" && <div><span>{ar?"دورية الإقرار":"Return cycle"}</span><b>{freq ? (ar ? freq==="Monthly"?"شهري":"ربع سنوي" : freq) : (ar?"غير محدد":"Not set")}</b></div>}
        {profile && !vat && licence && <div><span>{ar?"جهة الترخيص":"Licensing authority"}</span><b>{licence}</b></div>}
        {profile && canEditCompanyAccounts(session) && <Link to="/uae-setup"><Settings2 size={17} aria-hidden="true"/>{ar?"إعداد الشركة":"UAE setup"}</Link>}
      </header>
  );
}

export function useVatSuggestion() {
  const p=useUaeSetup();
  return completedPeriod(useSession().today,p?.taxmate_vat_filing_frequency,
    p?.taxmate_vat_filing_frequency==="Quarterly" ? p.taxmate_vat_first_period_start : undefined);
}
