/**
 * One Desk control: label + input, same fieldtypes as frappe.ui.form.Control.
 * Callers: DeskTabPanel. Link search: taxmate.api.resource.search_link.
 */
import { useFrappeGetCall } from "frappe-react-sdk";
import { METHOD } from "../lib/frappe";
import { t } from "../i18n/strings";
import { useId } from "react";

import { date, money } from "../lib/format";
import { fieldRequired, fieldVisible } from "../lib/dependsOn";
import type { LayoutField } from "../lib/docLayout";
import LinkField from "./LinkField";

type Props = {
  field: LayoutField;
  doc: Record<string, unknown>;
  onChange?: (fieldname: string, value: unknown) => void;
  disabled?: boolean;
};

function formatValue(field: LayoutField, raw: unknown): string {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw === "object") return "";
  const ft = field.fieldtype;
  if (ft === "Check") return Number(raw) ? "✓" : "";
  if (ft === "Date") return date(String(raw));
  if (ft === "Currency" || ft === "Float" || ft === "Percent") {
    const n = Number(raw);
    if (!Number.isFinite(n)) return String(raw);
    if (ft === "Percent") return `${n}%`;
    if (ft === "Currency") return money(n);
    return String(n);
  }
  if (ft === "Text Editor" || ft === "HTML Editor") {
    return String(raw).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
  return String(raw);
}

function isHtmlField(field: LayoutField): boolean {
  return field.fieldtype === "Text Editor" || field.fieldtype === "HTML Editor" || field.fieldtype === "HTML";
}

function viewHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

function selectOptions(options: string | null | undefined): string[] {
  if (!options) return [];
  return options.split("\n").map((s) => s.trim()).filter(Boolean);
}

function asStr(raw: unknown): string {
  if (raw == null) return "";
  return String(raw);
}

function DeclarationReceipt({ name, value, onSelect }: {
  name: string; value: string; onSelect: (value: string) => void;
}) {
  const doctype = "UAE CT Exemption Review";
  const files = useFrappeGetCall<{message: {files: {file_name: string; file_url: string; is_private: number}[]}}>(
    METHOD.attachments, { doctype, name }, `attachments-${doctype}-${name}`,
  );
  return <label className="tm-control">
    <span className="tm-control-label">{t("filing.receipt")}</span>
    <select className="ctl" style={{ minHeight: 44 }} value={value} onChange={e => onSelect(e.target.value)}>
      <option value="">—</option>
      {files.data?.message.files.filter(f => f.is_private).map(f =>
        <option key={f.file_url} value={f.file_url}>{f.file_name}</option>)}
    </select>
  </label>;
}

export default function DeskControl({ field, doc, onChange, disabled }: Props) {
  const id = useId();
  if (field.fieldtype === "Table" || field.fieldtype === "Table MultiSelect") return null;
  const raw = doc[field.fieldname];
  const reqd = fieldRequired(field, doc);
  const isCheck = field.fieldtype === "Check";
  const isText = field.fieldtype === "Text" || field.fieldtype === "Small Text"
    || field.fieldtype === "Long Text" || field.fieldtype === "Text Editor"
    || field.fieldtype === "HTML Editor" || field.fieldtype === "Code"
    || field.fieldtype === "Markdown Editor";
  const locked = disabled || (!!field.read_only_depends_on && fieldVisible(field.read_only_depends_on, doc)) || !!Number(field.read_only) || !!Number(field.is_virtual);
  const editable = !!onChange && !locked;

  if (!editable) {
    const value = formatValue(field, raw);
    const html = isHtmlField(field) && raw ? viewHtml(raw) : "";
    return (
      <div
        className={`tm-control${isCheck ? " check" : ""}${reqd ? " reqd" : ""}`}
        data-fieldname={field.fieldname}
        data-fieldtype={field.fieldtype}
      >
        <div className="tm-control-label">
          {field.label}
          {reqd ? <span className="tm-req" aria-hidden="true">*</span> : null}
        </div>
        {isCheck ? (
          <div className={`tm-control-check${Number(raw) ? " on" : ""}`} aria-hidden="true">
            {Number(raw) ? "✓" : ""}
          </div>
        ) : html ? (
          <div className="tm-control-html" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <div className={`tm-control-value${isText ? " multiline" : ""}${!value ? " empty" : ""}`}>
            {value || " "}
          </div>
        )}
      </div>
    );
  }

  const set = (value: unknown) => onChange(field.fieldname, value);

  if (field.fieldtype === "Attach" && field.fieldname === "authority_receipt" && doc.doctype === "UAE CT Exemption Review") {
    if (!doc.name) return null;
    return <DeclarationReceipt name={String(doc.name)} value={asStr(raw)} onSelect={set} />;
  }

  if (isCheck) {
    const on = !!Number(raw);
    return (
      <label
        className={`tm-control check${reqd ? " reqd" : ""}`}
        data-fieldname={field.fieldname}
        data-fieldtype="Check"
      >
        <input
          id={id}
          type="checkbox"
          checked={on}
          aria-required={reqd || undefined}
          onChange={(e) => set(e.target.checked ? 1 : 0)}
        />
        <span className="tm-control-label">
          {field.label}
          {reqd ? <span className="tm-req" aria-hidden="true">*</span> : null}
        </span>
      </label>
    );
  }

  const label = (
    <div className="tm-control-label">
      <label htmlFor={id}>
        {field.label}
        {reqd ? <span className="tm-req" aria-hidden="true">*</span> : null}
      </label>
    </div>
  );

  if (field.fieldtype === "Link" && field.options) {
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype="Link">
        {label}
        <LinkField
          id={id}
          doctype={field.options}
          value={asStr(raw)}
          onChange={set}
          searchMethod={field.searchMethod}
          filters={field.link_filters ?? undefined}
          required={reqd}
          placeholder=""
        />
      </div>
    );
  }

  if (field.fieldtype === "Dynamic Link" && field.options) {
    const dt = asStr(doc[field.options]);
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype="Dynamic Link">
        {label}
        {dt ? (
          <LinkField id={id} doctype={dt} value={asStr(raw)} onChange={set} required={reqd} placeholder="" />
        ) : (
          <input id={id} className="ctl" name={field.fieldname} value={asStr(raw)} autoComplete="off" aria-required={reqd || undefined} onChange={(e) => set(e.target.value)} />
        )}
      </div>
    );
  }

  if (field.fieldtype === "Select") {
    const opts = selectOptions(field.options);
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype="Select">
        {label}
        <select id={id} className="ctl" name={field.fieldname} value={asStr(raw)} aria-required={reqd || undefined} onChange={(e) => set(e.target.value)}>
          <option value="" />
          {opts.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    );
  }

  if (isText) {
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype={field.fieldtype}>
        {label}
        <textarea
          id={id}
          className="ctl"
          name={field.fieldname}
          rows={field.fieldtype === "Small Text" ? 3 : 6}
          value={asStr(raw)}
          aria-required={reqd || undefined}
          onChange={(e) => set(e.target.value)}
        />
      </div>
    );
  }

  if (field.fieldtype === "Date") {
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype="Date">
        {label}
        <input id={id} className="ctl" type="date" name={field.fieldname} value={asStr(raw).slice(0, 10)} aria-required={reqd || undefined} onChange={(e) => set(e.target.value)} />
      </div>
    );
  }

  if (field.fieldtype === "Datetime") {
    const v = asStr(raw).replace(" ", "T").slice(0, 16);
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype="Datetime">
        {label}
        <input
          id={id}
          className="ctl"
          type="datetime-local"
          name={field.fieldname}
          value={v}
          aria-required={reqd || undefined}
          onChange={(e) => set(e.target.value.replace("T", " "))}
        />
      </div>
    );
  }

  if (field.fieldtype === "Time") {
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype="Time">
        {label}
        <input id={id} className="ctl" type="time" name={field.fieldname} value={asStr(raw).slice(0, 8)} aria-required={reqd || undefined} onChange={(e) => set(e.target.value)} />
      </div>
    );
  }

  if (field.fieldtype === "Password") {
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype="Password">
        {label}
        <input id={id} className="ctl" type="password" name={field.fieldname} value={asStr(raw)} autoComplete="off" aria-required={reqd || undefined} onChange={(e) => set(e.target.value)} />
      </div>
    );
  }

  if (field.fieldtype === "Color") {
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype="Color">
        {label}
        <input id={id} className="ctl" type="color" name={field.fieldname} value={asStr(raw) || "#000000"} aria-required={reqd || undefined} onChange={(e) => set(e.target.value)} />
      </div>
    );
  }

  const numeric = field.fieldtype === "Int" || field.fieldtype === "Float"
    || field.fieldtype === "Currency" || field.fieldtype === "Percent" || field.fieldtype === "Rating";
  if (numeric) {
    return (
      <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype={field.fieldtype}>
        {label}
        <input
          id={id}
          className="ctl"
          type="number"
          aria-required={reqd || undefined}
          name={field.fieldname}
          inputMode={field.fieldtype === "Int" ? "numeric" : "decimal"}
          step={field.fieldtype === "Int" ? 1 : "any"}
          value={raw == null || raw === "" ? "" : String(raw)}
          onChange={(e) => {
            const s = e.target.value;
            if (s === "") { set(null); return; }
            const n = Number(s);
            set(Number.isFinite(n) ? n : s);
          }}
        />
      </div>
    );
  }

  return (
    <div className={`tm-control${reqd ? " reqd" : ""}`} data-fieldname={field.fieldname} data-fieldtype={field.fieldtype}>
      {label}
      <input
        id={id}
        className="ctl"
        name={field.fieldname}
        value={asStr(raw)}
        autoComplete="off"
        spellCheck={false}
        aria-required={reqd || undefined}
        onChange={(e) => set(e.target.value)}
      />
    </div>
  );
}
