/**
 * Desk form page: sections, columns, controls, grids — like ERPNext form layout.
 * Callers: DocTabShell for every non-Connections tab on sidebar DocTypes.
 * API: form_layout sections/columns. View is read-only; onChange makes controls editable.
 */
import { t } from "../i18n/strings";
import { fieldRequired, fieldVisible } from "../lib/dependsOn";
import type { DocTab, LayoutField } from "../lib/docLayout";
import { changeRows } from "../lib/gridRows";
import DeskControl from "./DeskControl";

type Props = {
  tab: DocTab;
  doc?: Record<string, unknown> | null;
  onChange?: (fieldname: string, value: unknown) => void;
  disabled?: boolean;
};

function FormGrid({
  field, rows, onChange, disabled,
}: {
  field: LayoutField;
  rows: Record<string, unknown>[];
  onChange?: (fieldname: string, value: unknown) => void;
  disabled?: boolean;
}) {
  const cols = field.columns ?? [];
  const additional = field.row_fields?.filter(f => !cols.some(c => c.fieldname === f.fieldname)) ?? [];
  if (!cols.length) return null;
  const editable = !!onChange && !disabled && !Number(field.read_only);

  function patch(next: Record<string, unknown>[]) {
    onChange?.(field.fieldname, next);
  }

  function setCell(i: number, name: string, value: unknown) {
    if ((rows[i][name] ?? "") === value) return;
    const next = rows.map((r, idx) => {
      if (idx !== i) return r;
      const updated = { ...r, [name]: value };
      if (name === "company" && value !== r.company) {
        for (const col of cols) if (col.filterByCompany) updated[col.fieldname] = "";
      }
      return updated;
    });
    patch(next);
  }

  function addRow() {
    patch(changeRows(rows, field, rows.length - 1, "below"));
  }

  return (
    <div className="tm-form-grid-wrap" data-fieldname={field.fieldname} tabIndex={-1}>
      <div className="tm-grid-title">
        {field.label}
        {Number(field.reqd) ? <span className="tm-req" aria-hidden="true">*</span> : null}
      </div>
      <div className="tm-form-grid">
        {rows.length === 0 && !editable ? (
          <div className="tm-grid-empty">{t("list.empty")}</div>
        ) : (
          <table>
            <thead>
              <tr className="tm-grid-heading-row">
                <th className="tm-grid-row-check">#</th>
                {cols.map((c) => (
                  <th key={c.fieldname}>
                    {c.label}
                    {Number(c.reqd) ? <span className="tm-req" aria-hidden="true">*</span> : null}
                  </th>
                ))}
                {additional.length > 0 && <th>{t("grid.details")}</th>}
                {editable ? <th className="tm-grid-row-check" /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={String(row.name || i)} className="tm-grid-row">
                  <td className="tm-grid-row-check">{i + 1}</td>
                  {cols.map((c) => (
                    <td key={c.fieldname}>
                      <DeskControl
                        field={c.filterByCompany
                          ? { ...c, link_filters: { ...c.link_filters as object, company: row.company || "" } }
                          : c}
                        disabled={c.filterByCompany && !row.company}
                        doc={row}
                        onChange={editable ? (fn, v) => setCell(i, fn, v) : undefined}
                      />
                    </td>
                  ))}
                  {additional.length > 0 && (
                    <td>
                      <details className="tm-row-fields">
                        <summary>{t("grid.details")}</summary>
                        {additional.filter(f => shown(f, row)).map(f => (
                          <DeskControl key={f.fieldname} field={f} doc={row}
                            onChange={editable ? (fn, v) => setCell(i, fn, v) : undefined} />
                        ))}
                      </details>
                    </td>
                  )}
                  {editable ? (
                    <td className="tm-grid-row-check">
                        <select
                          className="ctl customer-row-action"
                          aria-label={`${field.label} ${i + 1} – ${t("m.actions")}`}
                          value=""
                          onChange={(event) => patch(changeRows(rows, field, i, event.target.value))}
                        >
                          <option disabled value="">{t("m.actions")}</option>
                          {["above", "below", "duplicate", "up", "down"].map((action) => (
                            <option key={action} value={action}
                              disabled={(action === "up" && !i) || (action === "down" && i === rows.length - 1)}>
                              {t("cust." + action)}
                            </option>
                          ))}
                        </select>
                      <button type="button" className="btn quiet sm" onClick={() => patch(changeRows(rows, field, i, "remove"))}>
                        {t("common.remove")}
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {editable ? (
          <div className="tm-grid-actions">
            <button type="button" className="btn ghost sm" onClick={addRow}>{t("cust.addRow")}</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function isBlank(value: unknown): boolean {
  if (value == null || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/** Desk rule: depends_on must pass, and a read-only field with no value is not shown. */
export function shown(field: LayoutField, doc: Record<string, unknown>): boolean {
  if (!fieldVisible(field.depends_on, doc)) return false;
  const locked = Number(field.read_only) || (Number(doc.docstatus) && !field.allow_on_submit)
    || (field.read_only_depends_on && fieldVisible(field.read_only_depends_on, doc));
  if (locked && field.fieldtype !== "Check" && isBlank(doc[field.fieldname])) return false;
  return true;
}

function Column({
  fields, doc, onChange, disabled,
}: {
  fields: LayoutField[];
  doc: Record<string, unknown>;
  onChange?: (fieldname: string, value: unknown) => void;
  disabled?: boolean;
}) {
  /* Editable empty fields stay so columns line up like ERPNext; Desk hides only
     read-only fields that have no value (e.g. TaxMate's subscription fields). */
  const visible = fields.filter((f) => shown(f, doc));
  const scalars = visible.filter((f) => f.fieldtype !== "Table" && f.fieldtype !== "Table MultiSelect");
  const tables = visible.filter((f) => f.fieldtype === "Table" || f.fieldtype === "Table MultiSelect");
  return (
    <div className="tm-form-column">
      {scalars.length ? (
        <div className="tm-control-stack">
          {scalars.map((f) => (
            <DeskControl key={f.fieldname} field={f} doc={doc} onChange={onChange} disabled={disabled} />
          ))}
        </div>
      ) : null}
      {tables.map((f) => {
        const raw = doc[f.fieldname];
        const rows = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
        return (
          <FormGrid
            key={f.fieldname}
            field={f}
            rows={rows}
            onChange={onChange}
            disabled={disabled || (!!f.read_only_depends_on && fieldVisible(f.read_only_depends_on, doc))}
          />
        );
      })}
    </div>
  );
}

export default function DeskTabPanel({ tab, doc, onChange, disabled }: Props) {
  const sections = tab.sections ?? [];
  const data = doc ?? {};
  const emptyView = !onChange && (!doc || !Object.keys(doc).length);

  if (emptyView || !sections.length) {
    return <div className="tm-form-page"><p className="tm-form-empty">—</p></div>;
  }

  return (
    <div className="tm-form-page" data-tab={tab.id}>
      {sections.map((sec, idx) => {
        if (sec.hidden || !fieldVisible(sec.depends_on, data)) return null;
        const allFields = sec.columns.flat().filter((f) => shown(f, data));
        if (!allFields.length) return null;
        const nCols = Math.max(1, sec.columns.length);
        const body = (
            <div className={`tm-section-body cols-${nCols}`}>
              {sec.columns.map((col, i) => (
                <Column key={i} fields={col} doc={data} onChange={onChange} disabled={disabled} />
              ))}
            </div>
        );
        if (sec.collapsible && sec.label) {
          const expanded = (!!sec.collapsible_depends_on && fieldVisible(sec.collapsible_depends_on, data))
            || allFields.some(f => fieldRequired(f, data) && isBlank(data[f.fieldname]));
          return (
            <details key={sec.id} className="tm-form-section customer-section" open={expanded}>
              <summary className="tm-section-title">{sec.label}</summary>
              {body}
            </details>
          );
        }
        return (
          <section key={sec.id || `${tab.id}-${idx}`} className={`tm-form-section${sec.label ? "" : " unlabeled"}`}>
            {sec.label && !(data.__uaeRegister && allFields.length === 1 && allFields[0].fieldtype === "Table" && allFields[0].label === sec.label) ? (
              <div className="tm-section-head">
                <span className="tm-section-title">{sec.label}</span>
              </div>
            ) : null}
            {body}
          </section>
        );
      })}
    </div>
  );
}
