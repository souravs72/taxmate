import { useFrappeGetCall } from "frappe-react-sdk";
import { METHOD } from "../lib/frappe";
import { getLang } from "../lib/i18n";

type Attachment = { file_name: string; file_url: string; is_private: number };
export default function UaeEvidence({
  doctype,
  name,
  value,
  onChange,
  id,
}: {
  doctype: string;
  name?: string;
  value: string;
  onChange: (v: string) => void;
  id: string;
}) {
  const ar = getLang() === "ar";
  const { data, error } = useFrappeGetCall<{ message: { files: Attachment[] } }>(
    METHOD.attachments,
    { doctype, name },
    name ? "attachments-" + doctype + "-" + name : null
  );
  const files = data?.message.files.filter((file) => file.is_private && file.file_url) ?? [];
  if (!name)
    return <p id={id}>{ar ? "احفظ المسودة لإرفاق المستندات." : "Save a draft to attach evidence."}</p>;
  if (error) return <p role="alert">{ar ? "تعذر تحميل المرفقات." : "Attachments could not be loaded."}</p>;
  return (
    <select className="ctl" id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{ar ? "اختر مرفقاً خاصاً من السجل" : "Select a private file attached below"}</option>
      {files.map((f, i) => (
        <option value={f.file_url} key={i}>
          {f.file_name}
        </option>
      ))}
    </select>
  );
}
