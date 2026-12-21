import type { LayoutField } from "./docLayout";

type Row = Record<string, unknown>;

/** Copy only editable DocFields so duplicates never reuse the source row's identity. */
export function changeRows(rows: Row[], field: LayoutField, index: number, action: string) {
  const next = rows.slice();
  if (action === "remove") next.splice(index, 1);
  else if (action === "up" || action === "down") {
    const target = index + (action === "up" ? -1 : 1);
    if (target < 0 || target >= rows.length) return rows;
    [next[index], next[target]] = [next[target], next[index]];
  } else {
    const row: Row = { doctype: field.options };
    if (field.initialCompany) row.company = field.initialCompany;
    if (action === "duplicate") {
      for (const col of field.row_fields ?? field.columns ?? []) {
        if (!col.read_only && !col.is_virtual && col.fieldname in rows[index]) {
          row[col.fieldname] = rows[index][col.fieldname];
        }
      }
    }
    next.splice(action === "above" ? index : index + 1, 0, row);
  }
  return next.map((row, i) => ({ ...row, idx: i + 1 }));
}
