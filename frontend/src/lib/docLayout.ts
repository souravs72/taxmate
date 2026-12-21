/**
 * Hook + types for Desk Tab Break layout on SPA screens.
 * Callers: DocTabShell, DeskTabPanel, DocTabs.
 * API: METHOD.formLayout → taxmate.api.form_layout.get
 * Schema: tabs with sections/columns/field meta (label, fieldtype, options).
 * User: mimic erpnext like tabs and fields for all sidebar doctypes.
 */
import { useMemo, useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";

import { METHOD } from "./frappe";

export type LayoutField = {
  allow_on_submit?: number;
  fieldname: string;
  label: string;
  fieldtype: string;
  options?: string | null;
  reqd?: number;
  desk_reqd?: number;
  read_only?: number;
  depends_on?: string | null;
  mandatory_depends_on?: string | null;
  searchMethod?: string;
  row_fields?: LayoutField[];
  read_only_depends_on?: string | null;
  initialCompany?: string;
  filterByCompany?: boolean;
  link_filters?: unknown;
  default?: string | null;
  is_virtual?: number;
  columns?: LayoutField[];
};

export type LayoutSection = {
  depends_on?: string | null;
  hidden?: boolean;
  collapsible?: boolean;
  collapsible_depends_on?: string;
  id: string;
  label: string;
  columns: LayoutField[][];
};

export type DocTab = {
  depends_on?: string | null;
  hidden?: boolean;
  id: string;
  label: string;
  fieldname: string;
  fields: string[];
  sections?: LayoutSection[];
  is_connections?: boolean;
};

export type DocLayout = {
  doctype: string;
  tabs: DocTab[];
  has_connections: boolean;
};

export function useDocLayout(doctype: string | undefined, transform?: (tabs: DocTab[]) => DocTab[], selectedTab?: string) {
  const { data, error, isLoading } = useFrappeGetCall<{ message: DocLayout }>(
    METHOD.formLayout,
    { doctype },
    doctype ? `form-layout-${doctype}` : null,
  );
  const layout = data?.message;
  const tabs = transform ? transform(layout?.tabs ?? []) : layout?.tabs ?? [];
  const [localActive, setActive] = useState<string>("");
  const active = selectedTab ?? localActive;

  const resolvedActive = useMemo(() => {
    if (active && tabs.some((t) => t.id === active)) return active;
    return tabs[0]?.id ?? "__details";
  }, [tabs, active]);

  const activeTab = tabs.find((t) => t.id === resolvedActive) ?? tabs[0];

  return {
    layout,
    tabs,
    active: resolvedActive,
    setActive,
    activeTab,
    isConnections: !!activeTab?.is_connections,
    isDetails: !activeTab || activeTab.id === "__details" || activeTab.id === tabs[0]?.id,
    error,
    isLoading,
    fieldSet: new Set(activeTab?.fields ?? []),
  };
}
