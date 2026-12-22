import { Paperclip, RefreshCw, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";
import { useSWRConfig } from "swr";
import { METHOD, DT } from "../lib/frappe";
import { useSession } from "../lib/session";
import { useListViewSpec } from "../lib/listMeta";
import { spaRoleOf } from "../lib/roles";
import { confirmCancel } from "../lib/workflow";
import { getLang } from "../lib/i18n";
import { t } from "../i18n/strings";
import { useDeleteDraftAction } from "../lib/useDraftDelete";
import { ErrorBox } from "./ui";

type Filing = {
  company_trn?: string;
  name: string;
  modified?: string;
  docstatus?: number;
  generated_on?: string;
};
export default function FilingActions({
  doctype,
  doc,
  refresh,
  disabled = false,
}: {
  doctype: string;
  doc: Filing;
  refresh: () => Promise<unknown>;
  disabled?: boolean;
}) {
  const { name, modified, docstatus } = doc;
  const { spec } = useListViewSpec(doctype);
  const role = spaRoleOf(useSession());
  const nav = useNavigate();
  const { mutate } = useSWRConfig();
  const listPath = doctype === DT.ctFiling ? "/ct-filings" : "/vat-201";
  const remove = useDeleteDraftAction({ doctype, name, listPath });
  const worksheet = useFrappePostCall<{ message: { pdf_attached?: boolean } }>(
    "taxmate.api.workflow.worksheet"
  );
  const submit = useFrappePostCall(METHOD.submit);
  const cancel = useFrappePostCall(METHOD.cancel);
  const amend = useFrappePostCall<{ message: { name: string } }>(METHOD.amend);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState("");
  const ar = getLang() === "ar";
  const perms = spec?.permissions;
  const revise = role === "owner" || role === "accountant";
  async function run(action: "generate" | "pack" | "submit" | "cancel" | "amend") {
    if (lock.current || disabled || !modified) return;
    if (
      action === "submit" &&
      !window.confirm(
        ar
          ? "هل قدمت الإقرار في إمارات تاكس؟ سيعاد الحساب وسيُسجل كمقدم في تاكس ميت فقط."
          : "Already filed in EmaraTax? TaxMate will recalculate this return and record it as filed locally."
      )
    )
      return;
    if (action === "cancel" && !confirmCancel(name)) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    setNotice("");
    try {
      if (action === "amend") {
        const response = await amend.call({ doctype, name });
        nav(listPath + "/" + encodeURIComponent(response.message.name));
        return;
      }
      if (action === "cancel") await cancel.call({ doctype, name });
      else if (action === "submit") await submit.call({ doc: { doctype, name, modified } });
      else {
        const result = await worksheet.call({ doctype, name, modified, action });
        if (action === "pack") {
          await mutate("attachments-" + doctype + "-" + name);
          setNotice(
            result.message.pdf_attached
              ? ar
                ? "أُرفقت ملفات CSV وPDF."
                : "CSV files and worksheet PDF attached."
              : ar
              ? "أُرفقت ملفات CSV فقط. استخدم الطباعة لملف PDF."
              : "CSV files attached. Use Print for the worksheet PDF."
          );
        } else setNotice(ar ? "تم تحديث ورقة العمل." : "Worksheet recalculated.");
      }
      await refresh();
    } catch (e) {
      setError(e);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const needsRegistration = doctype === DT.ctFiling && !doc.company_trn;
  const draft = docstatus === 0;
  if (!perms || !(draft ? perms.write : revise && (docstatus === 1 ? perms.cancel : perms.amend)))
    return null;
  return (
    <>
      <fieldset
        disabled={busy || disabled || remove.loading || !modified}
        aria-busy={busy}
        aria-label={ar ? "إجراءات الإقرار" : "Filing actions"}
        style={doctype === DT.vat201 ? undefined : {
          border: 0,
          padding: 0,
          margin: "0 0 16px",
          minWidth: 0,
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        {draft && (
          <button className="btn ghost" type="button" onClick={() => void run("generate")}>
            {doctype === DT.vat201 && <RefreshCw size={15} aria-hidden="true" />}
            {doctype === DT.vat201 ? t("v201.generate") : ar ? "إعادة الحساب" : "Recalculate"}
          </button>
        )}
        {draft && !needsRegistration && doc.generated_on && (
          <button className="btn ghost" type="button" onClick={() => void run("pack")}>
            {doctype === DT.vat201 && <Paperclip size={15} aria-hidden="true" />}
            {ar ? "إرفاق حزمة المحاسب" : "Attach accountant pack"}
          </button>
        )}
        {draft && perms.delete && (
          <button className="btn quiet" type="button" onClick={remove.onDelete}>
            {doctype === DT.vat201 && <Trash2 size={15} aria-hidden="true" />}
            {t("inv.delete")}
          </button>
        )}
        {draft && !needsRegistration && perms.submit && (
          <button className="btn" type="button" onClick={() => void run("submit")}>
            {ar ? "تسجيل التقديم" : "Mark as filed"}
          </button>
        )}
        {docstatus === 1 && (
          <button className="btn ghost" type="button" onClick={() => void run("cancel")}>
            {t("inv.cancel")}
          </button>
        )}
        {docstatus === 2 && (
          <button className="btn" type="button" onClick={() => void run("amend")}>
            {t("inv.amend")}
          </button>
        )}
      </fieldset>
      {notice && <p role="status">{notice}</p>}
      {error || remove.error ? <ErrorBox error={error || remove.error} /> : null}
    </>
  );
}
