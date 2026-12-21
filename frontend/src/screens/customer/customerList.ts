export const operators = ["=", "!=", "like", "not like", ">", ">=", "<", "<=", "is"];
export type Condition = [string, string, string];

export function conditions(raw: string, fields: string[]): Condition[] {
  if (!raw) return [];
  try {
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values)) return [];
    return values.filter(
      (v) =>
        Array.isArray(v) &&
        v.length === 3 &&
        fields.includes(v[0]) &&
        operators.includes(v[1]) &&
        typeof v[2] === "string" &&
        !!v[2].trim() &&
        (v[1] !== "is" || ["set", "not set"].includes(v[2]))
    );
  } catch {
    return [];
  }
}

export function filterValue([key, op, value]: Condition): Condition {
  return [key, op, op.endsWith("like") ? "%" + value + "%" : value];
}

export function customerCsv(rows: Record<string, unknown>[], columns: { fieldname: string; label: string }[]) {
  function cell(v: unknown) {
    const raw = String(v ?? "");
    const safe = /^\s*[=+@-]|^[\t\r\n]/.test(raw) && typeof v !== "number" ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return (
    "\ufeff" +
    [
      columns.map((c) => cell(c.label)).join(","),
      ...rows.map((row) => columns.map((c) => cell(row[c.fieldname])).join(",")),
    ].join("\r\n")
  );
}
