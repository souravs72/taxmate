/**
 * Meta-driven DocType list matching Desk defaults:
 * in_list_view columns, in_standard_filter filters, click-sort, pagination,
 * local column picker. API: taxmate.api.list_view.list_view_spec + resource.get_list.
 */
import { useState, useCallback, useMemo, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { Filter } from "frappe-react-sdk";

import { CustomerListTools } from "../screens/customer/CustomerListTools";
import { conditions, filterValue } from "../screens/customer/customerList";
import { METHOD } from "../lib/frappe";
import { lookupTypes, onHold } from "../screens/customer/customer";
import { useDocList } from "../lib/resource";
import { useFilteredCount, useListParams, type FilterTuple } from "../lib/list";
import { searchOrFilters, useListViewSpec, type ListColumn } from "../lib/listMeta";
import { useDraftDelete } from "../lib/useDraftDelete";
import { useSession } from "../lib/session";
import { canWrite } from "../lib/roles";
import { date, money, pct, qty } from "../lib/format";
import { t, tStatus } from "../i18n/strings";
import { Card, PageHead, Pill } from "./ui";
import { DataTable, ListFooter, type Column } from "./DataTable";
import { FilterBar, LinkFilter, SearchFilter, SelectFilter } from "./filters";
import { ColumnPicker } from "./ColumnPicker";
import BulkDraftBar from "./BulkDraftBar";
import { FolderOpen } from "lucide-react";
import { RegisterIntro, RegisterHint } from "./UaeWorkspace";
import { getLang } from "../lib/i18n";
import { registerFields } from "../lib/uaeRegisters";
import { IfCanWrite } from "./RoleGate";

const PAGE = 20;

export type DocListProps = {
  doctype: string;
  /** Path prefix without trailing slash, e.g. `/customers`. */
  routeBase: string;
  title: string;
  newLabel?: string;
  emptyLabel?: string;
  searchPlaceholder?: string;
  /** Override auto draft/all delete mode. */
  deleteMode?: "draft" | "all";
  /** Hide the New button (registers that must be created from a source doc). */
  hideNew?: boolean;
};

type Row = { name: string; docstatus?: number; status?: string; [key: string]: unknown };

export function statusClass(status?: string): string {
  if (!status) return "p-flat";
  const s = status.toLowerCase();
  if (
    [
      "active",
      "paid",
      "completed",
      "filed",
      "cleared",
      "compliant",
      "closed",
      "submitted",
      "approved",
      "present",
      "accepted",
      "generated",
      "validated",
      "sent to bank",
      "enabled",
      "yes",
    ].includes(s)
  ) {
    return "p-done";
  }
  if (
    [
      "draft",
      "open",
      "to deliver and bill",
      "suspended",
      "on leave",
      "half day",
      "partly paid",
      "partly paid and discounted",
      "queued",
    ].includes(s)
  ) {
    return "p-open";
  }
  if (
    [
      "cancelled",
      "overdue",
      "unpaid",
      "left",
      "inactive",
      "rejected",
      "failed",
      "absent",
      "disabled",
      "no",
    ].includes(s)
  ) {
    return "p-cxl";
  }
  return "p-flat";
}

function formatCell(col: ListColumn, row: Row): ReactNode {
  const raw = row[col.fieldname];
  if (raw == null || raw === "") return "—";
  if (
    col.fieldname === "deadline_status" ||
    col.fieldname === "status" ||
    (col.fieldtype === "Select" && col.fieldname.toLowerCase().includes("status"))
  ) {
    return <Pill cls={statusClass(String(raw))}>{tStatus(String(raw))}</Pill>;
  }
  switch (col.fieldtype) {
    case "Currency":
      return money(raw as number);
    case "Float":
      return qty(raw as number);
    case "Percent":
      return pct(raw as number);
    case "Int":
    case "Long Int":
      return String(Math.round(Number(raw)));
    case "Date":
    case "Datetime":
      return date(String(raw));
    case "Check":
      return Number(raw) ? t("list.yes") : t("list.no");
    case "Link":
    case "Data":
    case "Small Text":
    case "Text":
    default:
      return String(raw);
  }
}

function numericClass(fieldtype: string): string | undefined {
  return ["Currency", "Float", "Int", "Long Int", "Percent"].includes(fieldtype) ? "n" : undefined;
}

function roleFor(col: ListColumn, titleField?: string | null): Column<Row>["role"] {
  if (col.fieldname === titleField || col.fieldname === "name") return "title";
  if (col.fieldname === "status") return "status";
  if (col.fieldtype === "Currency") return "amount";
  if (col.fieldtype === "Date" || col.fieldtype === "Datetime") return "meta";
  return undefined;
}

export function DocList({
  doctype,
  routeBase,
  title,
  newLabel,
  emptyLabel,
  searchPlaceholder,
  deleteMode,
  hideNew,
}: DocListProps) {
  const nav = useNavigate();
  const session = useSession();
  const { get, set, setMany, page, setPage, start } = useListParams(PAGE);
  const {
    spec,
    visibleColumns,
    isLoading: metaLoading,
    error: metaError,
    setVisibleFieldnames,
  } = useListViewSpec(doctype);

  const customer = doctype === "Customer";
  const scope = doctype === "UAE VAT Group" ? "representative_company" : doctype.startsWith("UAE ") ? "company" : "";
  const company = scope ? session.company : "";
  const prefKey = JSON.stringify(["taxmate.quick.Customer", session.user, session.company]);
  const [savedQuick, setSavedQuick] = useState<{ key: string; fields: string[] }>();
  const allFields = useMemo(() => (spec ? [...spec.columns, ...(spec.extra_columns ?? [])] : []), [spec]);
  const quick = useMemo(() => {
    const defaults = spec?.standard_filters.map((f) => f.fieldname) ?? [];
    if (!customer) return defaults;
    if (savedQuick?.key === prefKey) return savedQuick.fields;
    try {
      const pref = JSON.parse(localStorage.getItem(prefKey) ?? "null");
      return Array.isArray(pref) ? pref.filter((f) => typeof f === "string") : defaults;
    } catch {
      return defaults;
    }
  }, [spec, customer, prefKey, savedQuick]);
  const quickFields = useMemo(
    () => (customer ? allFields.filter((f) => quick.includes(f.fieldname)) : (spec?.standard_filters ?? []).filter(f => !company || f.fieldname !== scope)),
    [customer, quick, allFields, spec, company, scope]
  );
  const advanced = customer
    ? conditions(
        get("filters"),
        allFields.map((c) => c.fieldname)
      )
    : [];
  const q = get("q");
  const sortField = get("sort") || spec?.sort_field || "modified";
  const sortOrder = (get("order") || spec?.sort_order || "desc") as "asc" | "desc";

  // Standard-filter values are keyed f_<fieldname> in the URL.
  const linkedCustomer = get("linked_customer");
  const orderedItem = doctype === "Sales Order" ? get("ordered_item") : "";
  const filterKey = spec
    ? quickFields.map((sf) => `${sf.fieldname}=${get(`f_${sf.fieldname}`)}`).join("&") +
      JSON.stringify([doctype, linkedCustomer, orderedItem, advanced])
    : "";
  const filtersStable = useMemo(() => {
    const f: FilterTuple[] = [];
    if (!spec) return f;
    if (company) f.push([scope,"=",company]);
    if (orderedItem) {
      f.push(["docstatus", "=", 1], ["Sales Order Item", "item_code", "=", orderedItem]);
    }
    if (linkedCustomer) {
      if (["Payment Entry", "Bank Account", "Subscription"].includes(doctype)) {
        f.push(["party_type", "=", "Customer"], ["party", "=", linkedCustomer]);
      } else if (doctype === "Quotation" || doctype === "Opportunity") {
        f.push(
          [doctype === "Quotation" ? "quotation_to" : "opportunity_from", "=", "Customer"],
          ["party_name", "=", linkedCustomer]
        );
      } else if (
        [
          "Sales Order",
          "Sales Invoice",
          "Delivery Note",
          "Pricing Rule",
          "Installation Note",
          "Dunning",
          "Project",
          "Issue",
        ].includes(doctype)
      ) {
        f.push(["customer", "=", linkedCustomer]);
      }
    }
    f.push(...advanced.map(filterValue));
    for (const sf of quickFields) {
      const v = get(`f_${sf.fieldname}`);
      if (!v) continue;
      if (sf.fieldtype === "Data" || sf.fieldtype === "Small Text") {
        f.push([sf.fieldname, "like", `%${v}%`]);
      } else if (sf.fieldtype === "Check") {
        f.push([sf.fieldname, "=", Number(v)]);
      } else {
        f.push([sf.fieldname, "=", v]);
      }
    }
    return f;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, filterKey, scope, company]);

  const orFilters = useMemo(() => (spec ? searchOrFilters(spec, q) : []), [spec, q]);

  const fetchFields = useMemo(() => {
    if (!spec) return ["name"];
    const set = new Set(spec.fields);
    for (const c of visibleColumns) set.add(c.fieldname);
    set.add(sortField);
    return [...set];
  }, [spec, visibleColumns, sortField]);

  const list = useDocList<Row>(
    doctype,
    {
      fields: fetchFields,
      filters: filtersStable as unknown as Filter<Row>[],
      orFilters: orFilters.length ? (orFilters as unknown as Filter<Row>[]) : undefined,
      orderBy: { field: sortField, order: sortOrder },
      limit: PAGE,
      limit_start: start,
    },
    spec ? undefined : null
  );
  const { total, mutate: refreshCount } = useFilteredCount(
    doctype,
    filtersStable,
    orFilters.length ? orFilters : undefined,
    !!spec
  );

  const rows = list.data ?? [];
  const writable = canWrite(session);
  const mode = deleteMode ?? (spec?.is_submittable ? "draft" : "all");
  const refreshList = useCallback(() => {
    void list.mutate();
    void refreshCount();
  }, [list, refreshCount]);
  const draftDelete = useDraftDelete({
    doctype,
    onDone: refreshList,
    enabled: doctype === "UAE Late Filing Notice" ? false : customer ? !!(spec?.permissions?.print || spec?.permissions?.export || writable) : writable && !!spec?.permissions?.delete,
    mode,
    clearDeps: [q, page, filterKey, sortField, sortOrder],
  });

  const onSort = useCallback(
    (field: string) => {
      if (field === sortField) {
        setMany({ sort: field, order: sortOrder === "asc" ? "desc" : "asc" });
      } else {
        setMany({ sort: field, order: "asc" });
      }
    },
    [sortField, sortOrder, setMany]
  );

  const layout = useMemo(() => registerFields(doctype, new Set(allFields.map(f => f.fieldname))), [doctype, allFields]);
  const locked = useMemo(() => {
    if (layout?.length) return [layout[0]];
    const out = ["name"];
    if (spec?.title_field) out.unshift(spec.title_field);
    return out;
  }, [spec, layout]);

  const hasStatus = visibleColumns.some(f => f.fieldname === "status");
  const columns: Column<Row>[] = useMemo(
    () =>
      visibleColumns.map((c) => ({
        key: c.fieldname,
        header: c.label,
        className: numericClass(c.fieldtype),
        sortable: true,
        role: layout && c.fieldname === layout[0] ? "title" :
          c.fieldname === "deadline_status" ? "status" : roleFor(c, spec?.title_field),
        cell: (row) => {
          const value = formatCell(c, row);
          if (layout) {
            if (c.fieldname === "deadline_status" && hasStatus && row.status && row.status === row.deadline_status)
              return <span className="uae-duplicate">—</span>;
            if (c.fieldname === layout[0] && spec?.is_submittable && !hasStatus && row.docstatus != null)
              return <span className="uae-record">{value}
                <small>{tStatus(["Draft", "Submitted", "Cancelled"][row.docstatus])}</small>
              </span>;
            if (c.fieldtype === "Date" && c.fieldname !== layout[0])
              return <><span className="uae-date-label">{c.label} </span>{value}</>;
          }
          if (doctype === "Customer" && c.fieldname === (spec?.title_field || "name") && onHold(row, spec?.today || ""))
            return <>{value} <Pill cls="p-cxl">{t("supp.onHold")}</Pill></>;
          return value;
        },
      })),
    [visibleColumns, spec, doctype, layout, hasStatus]
  );

  const standardFilterControls = useMemo(() => {
    if (!spec) return null;
    return quickFields.map((sf) => {
      const key = `f_${sf.fieldname}`;
      const value = get(key);
      const label = sf.label || sf.fieldname;
      if (sf.fieldtype === "Link" && sf.options) {
        return (
          <LinkFilter
            key={sf.fieldname}
            doctype={sf.options}
            searchMethod={customer && lookupTypes.has(sf.options) ? METHOD.customerLookup : undefined}
            value={value}
            onChange={(v) => set(key, v)}
            placeholder={label}
          />
        );
      }
      if (sf.fieldtype === "Select" && sf.options) {
        const opts = String(sf.options)
          .split("\n")
          .filter(Boolean)
          .map((o) => ({
            value: o,
            label: tStatus(o) !== o ? tStatus(o) : o,
          }));
        return (
          <SelectFilter
            key={sf.fieldname}
            value={value}
            onChange={(v) => set(key, v)}
            allLabel={label}
            options={opts}
            label={label}
          />
        );
      }
      if (sf.fieldtype === "Check") {
        return (
          <SelectFilter
            key={sf.fieldname}
            value={value}
            onChange={(v) => set(key, v)}
            allLabel={label}
            options={[
              { value: "1", label: t("list.yes") },
              { value: "0", label: t("list.no") },
            ]}
            label={label}
          />
        );
      }
      if (sf.fieldtype === "Date") {
        return (
          <input
            key={sf.fieldname}
            className="ctl"
            type="date"
            value={value}
            aria-label={label}
            onChange={(e) => set(key, e.target.value)}
          />
        );
      }
      return (
        <input
          key={sf.fieldname}
          className="ctl"
          type="search"
          value={value}
          placeholder={label}
          aria-label={label}
          onChange={(e) => set(key, e.target.value)}
        />
      );
    });
  }, [spec, quickFields, get, set, customer]);

  const loading = metaLoading || (!!spec && list.isLoading);
  const error = metaError || list.error;
  const ar = getLang() === "ar";
  const unfiltered = !q && !quickFields.some(f => get("f_" + f.fieldname)) && !start;
  const vacant = layout && unfiltered && !loading && !error && list.data?.length === 0;
  const single = doctype === "UAE UBO Register";
  const existing = single && rows[0]?.name;
  const createLabel = doctype === "UAE CT Filing Log" ? (ar ? "إعداد الإقرار" : "Prepare return")
    : doctype === "UAE ESR Filing" ? (ar ? "تسجيل إقرار سابق" : "Record past filing")
    : single ? (ar ? "إنشاء السجل" : "Create register") : newLabel ?? t("list.new");

  return (
    <>
      <PageHead
        title={title}
        actions={
          existing ? (
            <button className="btn" type="button" onClick={() => nav(routeBase + "/" + encodeURIComponent(existing))}>
              {ar ? "فتح السجل" : "Open register"}
            </button>
          ) : !hideNew && spec?.permissions?.create && (!single || vacant) ? (
            <IfCanWrite>
              <button className="btn" type="button" onClick={() => nav(`${routeBase}/new`)}>
                {createLabel}
              </button>
            </IfCanWrite>
          ) : undefined
        }
      />
      <RegisterIntro empty={!!vacant} />
      {vacant ? (
        <section className="uae-empty">
          <FolderOpen size={26} strokeWidth={1.5} aria-hidden="true" />
          <div>
            <h2>{ar ? "لا توجد سجلات متاحة لهذه الشركة" : "No records visible for this company"}</h2>
            <RegisterHint />
          </div>
        </section>
      ) : <Card bodyClass={null as unknown as string}>
        <div className={customer ? "list-toolbar customer-toolbar" : "list-toolbar"}>
          <FilterBar>
            <SearchFilter
              value={q}
              onChange={(v) => set("q", v)}
              placeholder={searchPlaceholder ?? t("list.search")}
            />
            {orderedItem && (
              <button type="button" className="btn ghost" onClick={() => set("ordered_item", "")}>
                {orderedItem} ×
              </button>
            )}
            {linkedCustomer && (
              <button type="button" className="btn ghost" onClick={() => set("linked_customer", "")}>
                {linkedCustomer} ×
              </button>
            )}
            {standardFilterControls}
          </FilterBar>
          {spec && (
            <ColumnPicker
              all={allFields}
              visible={visibleColumns.map((c) => c.fieldname)}
              locked={locked}
              onChange={setVisibleFieldnames}
            />
          )}
        </div>

        {customer && spec && (
          <CustomerListTools
            key={JSON.stringify([...draftDelete.picked])}
            spec={spec}
            fields={allFields}
            columns={visibleColumns}
            quick={quick}
            setQuick={(keys) => {
              setSavedQuick({ key: prefKey, fields: keys });
              setMany(Object.fromEntries(quick.filter((k) => !keys.includes(k)).map((k) => ["f_" + k, ""])));
              try {
                localStorage.setItem(prefKey, JSON.stringify(keys));
              } catch {
                /* Keep the in-memory choice. */
              }
            }}
            selected={draftDelete}
            writable={writable}
            active={advanced}
            change={(values) => set("filters", values.length ? JSON.stringify(values) : "")}
            reset={() =>
              setMany({
                q: "",
                filters: "",
                ...Object.fromEntries(allFields.map((c) => ["f_" + c.fieldname, ""])),
              })
            }
            refresh={refreshList}
            filters={filtersStable}
            orFilters={orFilters}
            order={sortField + " " + sortOrder}
          />
        )}
        <BulkDraftBar drafts={draftDelete} allowDelete={writable && !!spec?.permissions?.delete} />

        <DataTable<Row>
          rows={rows}
          rowKey={(r) => r.name}
          onOpen={(r) => nav(`${routeBase}/${encodeURIComponent(r.name)}`)}
          state={{
            isLoading: loading,
            error,
            onRetry: () => {
              void list.mutate();
            },
          }}
          emptyLabel={emptyLabel ?? t("list.emptyGeneric")}
          columns={columns}
          selection={draftDelete.selection(rows)}
          sort={{ field: sortField, order: sortOrder, onChange: onSort }}
        />

        {(!layout || page > 0 || rows.length === PAGE || Number(total) > PAGE) &&
          <ListFooter shown={rows.length} total={total} page={page} pageSize={PAGE} onPage={setPage} />}
      </Card>}
    </>
  );
}

export default DocList;
