import { useExport } from "../../lib/useExport";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useFrappePostCall } from "frappe-react-sdk";
import { ActionMenu } from "../../components/ActionMenu";
import { ColumnPicker } from "../../components/ColumnPicker";
import LinkField from "../../components/LinkField";
import { ErrorBox } from "../../components/ui";
import { t } from "../../i18n/strings";
import { METHOD } from "../../lib/frappe";
import type { ListColumn, ListViewSpec } from "../../lib/listMeta";
import type { FilterTuple } from "../../lib/list";
import type { DraftDeleteApi } from "../../lib/useDraftDelete";
import { customerAdmin, copyCustomerUrl } from "./customerAdmin";
import { customerCsv, operators, type Condition } from "./customerList";
import "./customer.css";

type Row = Record<string, unknown> & { name: string };
type Props = {
  spec: ListViewSpec;
  fields: ListColumn[];
  columns: ListColumn[];
  quick: string[];
  setQuick: (keys: string[]) => void;
  selected: DraftDeleteApi;
  writable: boolean;
  active: Condition[];
  change: (filters: Condition[]) => void;
  refresh: () => void;
  reset: () => void;
  filters: FilterTuple[];
  orFilters: FilterTuple[];
  order: string;
};

export function CustomerListTools({
  spec,
  fields,
  columns,
  quick,
  setQuick,
  selected,
  writable,
  active,
  change,
  refresh,
  reset,
  filters,
  orFilters,
  order,
}: Props) {
  const csv = useExport();
  const [action, setAction] = useState("");
  const [field, setField] = useState("");
  const [op, setOp] = useState("=");
  const [value, setValue] = useState("");
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState("");
  const nav = useNavigate();
  const batch = useFrappePostCall(METHOD.customerBatch);
  const fetchPage = useFrappePostCall<{ message: Row[] }>(METHOD.getList);
  const [running, setRunning] = useState(false);
  const busy = running || selected.loading;
  const names = [...selected.picked];
  const perm = spec.permissions;
  const editFields = fields.filter((c) => spec.editable?.includes(c.fieldname));
  const filtering = action === "filter";
  const choices = filtering ? fields : editFields;
  const df = choices.find((c) => c.fieldname === field);
  const choose = (key: string) => {
    setAction(key);
    setField((key === "edit" ? editFields : fields)[0]?.fieldname ?? "");
    setOp("=");
    setValue("");
    setError(null);
    setNotice("");
  };
  const update = async (work: () => Promise<void>) => {
    if (busy) return;
    setRunning(true);
    setError(null);
    setNotice("");
    try {
      await work();
    } catch (e) {
      setError(e);
    } finally {
      setRunning(false);
    }
  };
  async function download() {
    await csv.authorize("customers");
    const rows: Row[] = [];
    for (let start = 0; ; start += 200) {
      const { message } = await fetchPage.call({
        doctype: "Customer",
        fields: JSON.stringify(columns.map((c) => c.fieldname)),
        filters: JSON.stringify(names.length ? [...filters, ["name", "in", names]] : filters),
        or_filters: JSON.stringify(orFilters),
        order_by: order,
        limit_start: start,
        limit_page_length: 200,
      });
      rows.push(...message);
      if (message.length < 200) break;
    }
    await csv.authorize("customers");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([customerCsv(rows, columns)], { type: "text/csv;charset=utf-8" }));
    a.download = "Customers.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setNotice(t("cust.export") + " · " + rows.length);
  }
  const exportItem = {
    key: "export",
    label: t("cust.export"),
    hidden: !csv.allowed || !perm?.export,
    disabled: busy,
    onClick: () => void update(download),
  };
  const options =
    op === "is"
      ? ["set", "not set"]
      : df?.fieldtype === "Check"
      ? ["1", "0"]
      : df?.fieldtype === "Select"
      ? df.options?.split("\n").filter(Boolean)
      : null;
  const needsValue = !["clear", "rule"].includes(action);
  const tools = ["edit", "assign", "clear", "rule", "tag"].filter((k) => k !== "edit" || editFields.length);
  return (
    <section className="customer-list-tools">
      <div className="cust-tools">
        <button
          type="button"
          className="btn ghost"
          aria-expanded={filtering}
          onClick={() => choose(filtering ? "" : "filter")}
        >
          {t("cust.filter")}
          {active.length ? " · " + active.length : ""}
        </button>
        <ColumnPicker
          label={t("cust.quickFilters")}
          all={fields}
          locked={[]}
          visible={quick}
          onChange={setQuick}
        />
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            choose("");
            reset();
          }}
        >
          {t("cust.reset")}
        </button>
        <button type="button" className="btn ghost" onClick={refresh}>
          {t("cust.refresh")}
        </button>
        {names.length > 0 && (
          <ActionMenu
            label={t("cust.actions") + " · " + names.length}
            className="btn"
            items={[
              ...(writable && perm?.write
                ? tools.map((key) => ({
                    key,
                    label: t("cust." + key),
                    disabled: busy,
                    onClick: () => choose(key),
                  }))
                : []),
              exportItem,
              {
                key: "print",
                label: t("print.print"),
                hidden: !perm?.print,
                onClick: () =>
                  nav("/print/Customer/" + encodeURIComponent(names[0]), { state: { customers: names } }),
              },
            ]}
          />
        )}
        <ActionMenu
          label={t("cust.menu")}
          items={[
            {
              key: "copy",
              label: t("cust.copy"),
              onClick: () =>
                void update(async () => {
                  await copyCustomerUrl();
                  setNotice(t("cust.copied"));
                }),
            },
            ...(!names.length ? [exportItem] : []),
            ...customerAdmin(spec.admin, spec.developer, true),
          ]}
        />
      </div>
      {!!active.length && (
        <div className="cust-tools">
          {active.map(([key, operator, v], i) => (
            <button
              key={i}
              className="btn ghost"
              type="button"
              onClick={() => change(active.filter((_, j) => j !== i))}
            >
              {fields.find((c) => c.fieldname === key)?.label} {operator} {v} ×
            </button>
          ))}
        </div>
      )}
      {action && (filtering || !!names.length) && (
        <form
          className="cust-tools"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy || (needsValue && !value.trim())) return;
            if (filtering) {
              change([...active, [field, op, value]]);
              choose("");
              return;
            }
            if (!window.confirm(t("cust." + action) + " · " + names.length + "?")) return;
            void update(async () => {
              await batch.call({ names, action, value, field: action === "edit" ? field : "" });
              choose("");
              selected.clear();
              refresh();
              setNotice(t("form.saved") + " · " + names.length);
            });
          }}
        >
          <strong>{t("cust." + action)}</strong>
          {(filtering || action === "edit") && (
            <select
              className="ctl"
              aria-label={t("cust.field")}
              value={field}
              onChange={(e) => {
                setField(e.target.value);
                setValue("");
                setOp("=");
              }}
            >
              {choices.map((c) => (
                <option key={c.fieldname} value={c.fieldname}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
          {filtering && (
            <select
              className="ctl"
              aria-label={t("cust.operator")}
              value={op}
              onChange={(e) => {
                setOp(e.target.value);
                setValue("");
              }}
            >
              {operators.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          )}
          {needsValue &&
            (action === "assign" || (action === "edit" && df?.fieldtype === "Link") ? (
              <LinkField
                key={field + action}
                doctype={action === "assign" ? "User" : df!.options!}
                searchMethod={action === "assign" ? METHOD.customerLookup : undefined}
                placeholder={action === "assign" ? t("cust.user") : df?.label}
                value={value}
                onChange={setValue}
              />
            ) : (filtering || action === "edit") && options ? (
              <select
                className="ctl"
                aria-label={t("cust.value")}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              >
                <option value="">—</option>
                {options.map((v) => (
                  <option key={v} value={v}>
                    {op !== "is" && df?.fieldtype === "Check" ? t(v === "1" ? "list.yes" : "list.no") : v}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="ctl"
                type={action !== "tag" && df?.fieldtype === "Date" ? "date" : "text"}
                aria-label={t("cust.value")}
                placeholder={t("cust.value")}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            ))}
          <button className="btn" disabled={busy || (needsValue && !value.trim())}>
            {t("cust.apply")}
          </button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => choose("")}>
            {t("common.cancel")}
          </button>
        </form>
      )}
      {notice && <span role="status">{notice}</span>}
      {!!error && <ErrorBox error={error} />}
    </section>
  );
}
