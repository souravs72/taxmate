import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Settings2 } from "lucide-react";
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

export function UaeWorkspace({path, children}: {path:string; children:ReactNode}) {
  const session=useSession();
  const {company} = session;
  const route = path.split("/")[1];
  if (!canOpenRegister(path,session)) return <p role="alert">{getLang()==="ar"?"لا تملك صلاحية الوصول إلى هذا السجل.":"This register is unavailable for your role."}</p>;
  if (!guidance.has(route)) return <>{children}</>;
  return <Register key={JSON.stringify([company,path])} company={company || ""} route={route}
    list={path.replace(/\/$/,"")==="/"+route}>{children}</Register>;
}

function Register({company,route,list,children}: {company:string;route:string;list:boolean;children:ReactNode}) {
  const session=useSession();
  const ar = getLang()==="ar";
  const query = useFrappeGetCall<{message:Profile}>(METHOD.get, {doctype:DT.company,name:company},
    company ? "company-"+company : null, {revalidateOnFocus:false});
  const profile = query.data?.message?.name===company ? query.data.message : undefined;
  const vat = ["vat-201","uae-vat-groups","uae-bad-debt-relief","uae-customs-declarations","uae-capital-goods-adjustments"].includes(route);
  const freq = profile?.taxmate_vat_filing_frequency;
  const licence = profile?.uae_licence_authority;
  return <Setup.Provider value={profile}>
    <div className="uae-work">
      {list && <header className="uae-context">
        <div><strong>{company || (ar?"اختر الشركة":"Select a company")}</strong>
          <p>{guidance.get(route)?.[ar?1:0]}</p></div>
        {profile && vat && <div><span>{ar?"رقم التسجيل الضريبي":"VAT registration"}</span><b dir="auto">{profile.tax_id || (ar?"غير مسجل في الملف":"Not recorded")}</b></div>}
        {profile && route==="vat-201" && <div><span>{ar?"دورية الإقرار":"Return cycle"}</span><b>{freq ? (ar ? freq==="Monthly"?"شهري":"ربع سنوي" : freq) : (ar?"غير محدد":"Not set")}</b></div>}
        {profile && !vat && licence && <div><span>{ar?"جهة الترخيص":"Licensing authority"}</span><b>{licence}</b></div>}
        {profile && canEditCompanyAccounts(session) && <Link to="/uae-setup"><Settings2 size={17} aria-hidden="true"/>{ar?"إعداد الشركة":"UAE setup"}</Link>}
      </header>}
      {children}
    </div>
  </Setup.Provider>;
}

export function useVatSuggestion() {
  const p=useUaeSetup();
  return completedPeriod(useSession().today,p?.taxmate_vat_filing_frequency,
    p?.taxmate_vat_filing_frequency==="Quarterly" ? p.taxmate_vat_first_period_start : undefined);
}
