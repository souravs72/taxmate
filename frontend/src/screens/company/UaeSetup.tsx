import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import { Check, ChevronRight } from "lucide-react";
import { useSession } from "../../lib/session";
import { getLang } from "../../lib/i18n";
import { ErrorBox, Loading } from "../../components/ui";
import "./uae-setup.css";

type Values = Record<string, string>;
type State = {
  company: string;
  values: Values;
  conflicts: string[];
  step: number;
  stage: string;
  revision: string;
  owner: string;
  accountant: string;
};
type Field = [string, string, string, string[]?];
const registered = ["Registered", "Pending", "Not registered"];
const translations: Values = {
  Registered: "مسجل",
  Pending: "قيد الانتظار",
  "Not registered": "غير مسجل",
  Monthly: "شهري",
  Quarterly: "ربع سنوي",
  Individual: "منفرد",
  Representative: "ممثل",
  Member: "عضو",
  Mainland: "البر الرئيسي",
  "Free zone": "منطقة حرة",
  Other: "أخرى",
  "Register maintained": "السجل محدث",
  "Review needed": "تلزم المراجعة",
  "Not applicable": "لا ينطبق",
  Preparing: "قيد الإعداد",
  "Provider appointed": "تم تعيين مزود",
};
function sections(v: Values): Field[][] {
  const vat: Field[] = [["vat_status", "VAT registration", "التسجيل في ضريبة القيمة المضافة", registered]];
  if (v.vat_status === "Registered" || v.tax_id) {
    vat.push(
      ["tax_id", "VAT registration number", "رقم تسجيل ضريبة القيمة المضافة"],
      ["vat_start", "Effective date", "تاريخ السريان"],
      ["taxmate_vat_filing_frequency", "Return cycle", "دورية الإقرار", ["Monthly", "Quarterly"]],
      ["group_status", "VAT group role", "دور المجموعة الضريبية", ["Individual", "Representative", "Member"]]
    );
    if (v.taxmate_vat_filing_frequency === "Quarterly")
      vat.push(["taxmate_vat_first_period_start", "Start of a regular quarter", "بداية ربع سنة اعتيادي"]);
  }
  const ct: Field[] = [["ct_status", "Corporate Tax registration", "التسجيل في ضريبة الشركات", registered]];
  if (v.ct_status === "Registered" || v.ct_trn)
    ct.push(
      ["ct_trn", "Corporate Tax registration number", "رقم تسجيل ضريبة الشركات"],
      ["ct_certificate", "Certificate reference", "مرجع الشهادة"],
      ["ct_effective_from", "Effective from", "ساري من"],
      ["ct_effective_until", "Effective until (optional)", "ساري حتى (اختياري)"],
      ["ct_period_start", "Tax period start", "بداية الفترة الضريبية"],
      ["ct_period_end", "Tax period end", "نهاية الفترة الضريبية"]
    );
  const people: Field[] = [
    ["signatory", "Authorised signatory", "المفوض بالتوقيع"],
    ["authority_ref", "Signing authority reference", "مرجع التفويض"],
    [
      "ownership",
      "Beneficial ownership",
      "المستفيد الحقيقي",
      ["Register maintained", "Review needed", "Not applicable"],
    ],
    [
      "invoicing",
      "E-invoicing",
      "الفوترة الإلكترونية",
      ["Preparing", "Provider appointed", "Review needed", "Not applicable"],
    ],
  ];
  if (v.invoicing === "Provider appointed")
    people.push(
      ["provider", "Service provider", "مزود الخدمة"],
      [
        "legal_registration_identifier_type",
        "Registration ID type",
        "نوع معرّف التسجيل",
        ["TL", "EID", "PAS", "CD"],
      ],
      ["legal_registration_identifier", "Registration ID", "معرّف التسجيل"],
      ["uae_peppol_id", "Peppol participant ID", "معرّف مشارك بيبول"]
    );
  return [
    [
      ["legal_form", "Legal form", "الشكل القانوني"],
      ["tax_zone", "Jurisdiction", "الاختصاص", ["Mainland", "Free zone", "Other"]],
      ["trade_license_number", "Trade licence number", "رقم الرخصة التجارية"],
      ["uae_licence_authority", "Licensing authority", "جهة الترخيص"],
      ["date_of_establishment", "Established (optional)", "تاريخ التأسيس (اختياري)"],
      ["licence_expiry", "Licence expiry (optional)", "انتهاء الرخصة (اختياري)"],
      ["registered_address", "Registered address", "العنوان المسجل"],
      ["email", "Business email", "البريد الإلكتروني"],
    ],
    vat,
    ct,
    people,
  ];
}
const dates = new Set([
  "date_of_establishment",
  "licence_expiry",
  "vat_start",
  "taxmate_vat_first_period_start",
  "ct_effective_from",
  "ct_effective_until",
  "ct_period_start",
  "ct_period_end",
]);
const optional = new Set(["date_of_establishment", "licence_expiry", "ct_effective_until"]);
const endpoint = "taxmate.api.uae_setup.";
export default function UaeSetup() {
  const { company, user } = useSession();
  const { data, error, isLoading, mutate } = useFrappeGetCall<{ message: State }>(
    endpoint + "get_setup",
    { company },
    company ? "uae-setup-" + JSON.stringify([company, user]) : null,
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
  if (error) return <ErrorBox error={error} onRetry={() => void mutate()} />;
  if (!company) return <p>{getLang() === "ar" ? "اختر شركة" : "Select a company first."}</p>;
  if (isLoading || data?.message.company !== company) return <Loading />;
  return (
    <Wizard
      key={JSON.stringify([user, company])}
      initial={data.message}
      onSaved={(message) => void mutate({ message }, false)}
    />
  );
}

function Wizard({ initial, onSaved }: { initial: State; onSaved: (message: State) => void }) {
  const ar = getLang() === "ar";
  const lang = (en: string, arabic: string) => (ar ? arabic : en);
  const [record, setRecord] = useState(initial);
  const [values, setValues] = useState(initial.values);
  const [step, setStep] = useState(initial.step);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState<unknown>();
  const [finished, setFinished] = useState(initial.stage === "Complete");
  const [confirm, setConfirm] = useState(false);
  const lock = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { call, loading } = useFrappePostCall<{ message: State }>(endpoint + "save_setup");
  const names = ar
    ? ["الشركة", "القيمة المضافة", "ضريبة الشركات", "المسؤوليات", "المراجعة"]
    : ["Company", "VAT", "Corporate Tax", "Responsibilities", "Review"];
  const instructions = [
    lang(
      "Use the legal details on the trade licence. Check any values already on file.",
      "راجع البيانات المسجلة مقابل الرخصة التجارية."
    ),
    lang(
      "Use the registration certificate and the return calendar in EmaraTax.",
      "استخدم شهادة التسجيل وجدول الإقرارات في إمارات تاكس."
    ),
    lang(
      "Use the Corporate Tax certificate. Enter the exact period you are preparing.",
      "استخدم شهادة ضريبة الشركات والفترة الضريبية المحددة."
    ),
    lang(
      "Record who can sign and which registers need follow-up. Keep identity documents and passwords out of this form.",
      "حدد المفوض واحتياجات المتابعة دون إدخال كلمات المرور أو وثائق الهوية."
    ),
    lang(
      "Applying these details updates the company and its tax settings. It does not submit a return or change user access.",
      "تحديث بيانات الشركة وإعداداتها الضريبية دون تقديم إقرار أو تغيير الصلاحيات."
    ),
  ];
  const groups = sections(values);
  const missing = groups.flat().filter(([k]) => !optional.has(k) && !values[k]?.trim());
  const changes = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== record.values[k]));
  const dirty = Object.keys(changes).length > 0;
  useEffect(() => {
    heading.current?.focus();
  }, [step, finished]);
  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save(next: number, complete = false) {
    if (lock.current) return;
    lock.current = true;
    setFailure(null);
    setNotice("");
    try {
      const result = await call({
        company: record.company,
        revision: record.revision,
        step: next,
        changes,
        complete,
      });
      const saved = result.message;
      onSaved(saved);
      setRecord(saved);
      setValues(saved.values);
      setStep(next);
      setFinished(complete);
      setNotice(lang("Draft saved", "تم حفظ المسودة"));
    } catch (e) {
      setFailure(e);
    } finally {
      lock.current = false;
    }
  }
  if (finished)
    return (
      <section className="setup21">
        <p>{record.company}</p>
        <h1 ref={heading} tabIndex={-1}>
          {lang("Company setup saved", "تم حفظ إعداد الشركة")}
        </h1>
        <p>
          {lang(
            "Review the next tasks with your accountant. Registration and filing status must be verified separately.",
            "راجع المهام التالية مع محاسبك وتحقق من حالة التسجيل والتقديم بشكل مستقل."
          )}
        </p>
        <div className="setup21-links">
          {values.vat_status === "Registered" && <Link to="/vat-201">{names[1]}</Link>}
          {values.ct_status === "Registered" && <Link to="/ct-filings">{names[2]}</Link>}
          {values.ownership !== "Not applicable" && (
            <Link to="/ubo">{lang("Ownership register", "سجل المستفيد الحقيقي")}</Link>
          )}
          <Link to="/company?tab=uae">{lang("Company settings", "إعدادات الشركة")}</Link>
        </div>
        <button
          className="btn ghost"
          onClick={() => {
            setStep(0);
            setFinished(false);
            setConfirm(false);
          }}
        >
          {lang("Review setup", "مراجعة الإعداد")}
        </button>
      </section>
    );
  return (
    <section className="setup21">
      <p>{record.company}</p>
      <h1 ref={heading} tabIndex={-1}>
        {lang("UAE compliance setup", "إعداد الامتثال الإماراتي")}
      </h1>
      <ol>
        {names.map((name, i) => (
          <li key={name} aria-current={i === step ? "step" : undefined}>
            <button
              disabled={loading}
              type="button"
              onClick={() => {
                setStep(i);
                setConfirm(false);
              }}
            >
              <span>{i + 1}</span>
              {name}
            </button>
          </li>
        ))}
      </ol>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          if (step < 4) void save(step + 1);
          else if (confirm && !missing.length) void save(4, true);
        }}
      >
        <header>
          <h2>{names[step]}</h2>
          <p>{instructions[step]}</p>
        </header>
        {record.conflicts.length > 0 && (
          <p role="alert">
            {lang(
              "Company data changed. Review the updated values before saving.",
              "تغيرت البيانات. راجع القيم قبل الحفظ."
            )}
          </p>
        )}
        {step === 3 && (
          <p>
            {lang("Owner", "المالك")} · {record.owner || "—"}
            <br />
            {lang("Accountant", "المحاسب")} · {record.accountant || "—"}
          </p>
        )}
        {step < 4 ? (
          <fieldset disabled={loading} className="setup21-fields">
            {groups[step].map(([key, en, arabic, options]) => {
              const id = "setup-" + key;
              const set = (v: string) => {
                setValues({ ...values, [key]: v });
                setNotice("");
                setConfirm(false);
              };
              return (
                <label key={key} htmlFor={id}>
                  {lang(en, arabic)}
                  {!optional.has(key) && <span aria-hidden="true"> *</span>}
                  {options ? (
                    <select
                      className="ctl"
                      id={id}
                      value={values[key] || ""}
                      onChange={(e) => set(e.target.value)}
                    >
                      <option value="">{lang("Select", "اختر")}</option>
                      {options.map((o) => (
                        <option key={o} value={o}>
                          {ar ? translations[o] || o : o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="ctl"
                      id={id}
                      type={dates.has(key) ? "date" : key === "email" ? "email" : "text"}
                      maxLength={140}
                      value={values[key] || ""}
                      onChange={(e) => set(e.target.value)}
                    />
                  )}
                </label>
              );
            })}
          </fieldset>
        ) : (
          <>
            {missing.length > 0 && (
              <p role="alert">
                {lang(
                  "Complete the highlighted items before applying setup.",
                  "أكمل الحقول المميزة قبل تطبيق الإعداد."
                )}
              </p>
            )}
            {groups.map((fields, i) => (
              <section key={i}>
                <button
                  className="btn quiet"
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setStep(i);
                    setConfirm(false);
                  }}
                >
                  {names[i]} · {lang("Edit", "تعديل")} <ChevronRight size={16} />
                </button>
                <dl>
                  {fields.map(([key, en, arabic]) => (
                    <div key={key}>
                      <dt>{lang(en, arabic)}</dt>
                      <dd>
                        {values[key]?.trim() ? (
                          ar ? (
                            translations[values[key]] || values[key]
                          ) : (
                            values[key]
                          )
                        ) : optional.has(key) ? (
                          "—"
                        ) : (
                          <strong>{lang("Required", "مطلوب")}</strong>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
            <label className="setup21-confirm">
              <input
                type="checkbox"
                checked={confirm}
                disabled={loading || !!missing.length}
                onChange={(e) => setConfirm(e.target.checked)}
              />
              {lang(
                "I checked the entries against the company records.",
                "راجعت البيانات مقابل سجلات الشركة."
              )}
            </label>
          </>
        )}
        {failure ? <ErrorBox error={failure} /> : null}
        <footer>
          <div role="status">
            {notice && (
              <>
                <Check size={16} />
                {notice}
              </>
            )}
          </div>
          {step > 0 && (
            <button className="btn quiet" type="button" onClick={() => setStep(step - 1)} disabled={loading}>
              {lang("Back", "رجوع")}
            </button>
          )}
          <button className="btn ghost" type="button" disabled={loading} onClick={() => void save(step)}>
            {lang("Save draft", "حفظ مسودة")}
          </button>
          <button
            type="submit"
            className="btn"
            disabled={loading || (step === 4 && (!confirm || !!missing.length))}
          >
            {step === 4 ? lang("Apply setup", "تطبيق الإعداد") : lang("Save and continue", "حفظ ومتابعة")}
          </button>
        </footer>
      </form>
    </section>
  );
}
