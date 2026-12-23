/**
 * Desk form shell: sticky tabs + form page for every sidebar DocType.
 * Callers: detail/form screens across the SPA rail.
 * API: useDocLayout + DeskTabPanel + ConnectionsPanel.
 *
 * Default Details body is the Desk layout. `extras` / `after` are dashboard strips.
 * `editDetails` screens still pass their custom form as children (legacy until converted).
 * Without editDetails, children are alerts only (ErrorBox).
 */
import type { ReactNode } from "react";

import { useDocLayout, type DocTab } from "../lib/docLayout";
import Attachments from "./Attachments";
import DocTabs from "./DocTabs";
import ConnectionsPanel, { WorkOrderLinks } from "./ConnectionsPanel";
import { showTab } from "../lib/editorFields";
import { t } from "../i18n/strings";
import DeskTabPanel, { shown } from "./DeskTabPanel";
import { fieldVisible } from "../lib/dependsOn";
import { ErrorBox, Loading } from "./ui";

type Props = {
  className?: string;
  doctype: string;
  name: string;
  doc?: Record<string, unknown> | null;
  extras?: ReactNode;
  editor?: ReactNode;
  after?: ReactNode;
  /** Legacy custom Details body (children or details). */
  editDetails?: boolean;
  details?: ReactNode;
  children?: any;
  onChange?: (fieldname: string, value: unknown) => void;
  disabled?: boolean;
  /** Extra body under a tab's fields, by Desk tab fieldname (e.g. Desk's HTML address list). */
  selectedTab?: string;
  onTab?: (id: string) => void;
  transformTabs?: (tabs: DocTab[]) => DocTab[];
  tabPanels?: Record<string, ReactNode>;
};

export default function DocTabShell({
  className,
  doctype,
  name,
  doc,
  extras,
  editor,
  after,
  editDetails = false,
  details,
  children,
  onChange,
  disabled,
  selectedTab, onTab, transformTabs,
  tabPanels,
}: Props) {
  const context = { docstatus: 0, ...doc, __islocal: name ? 0 : 1 };
  const { layout, tabs, active, setActive, activeTab, isConnections, isDetails, isLoading, error } =
    useDocLayout(doctype, (layout) => {
      const all = transformTabs ? transformTabs(layout) : layout;
      return all.filter((tab, index) => {
        if (!showTab(doctype, tab, context, !name)) return false;
        if (index === 0 && editDetails) return true;
        if (index && tab.fields.length && !tabPanels?.[tab.id] && !tab.is_connections &&
            !tab.sections?.some(section => !section.hidden && fieldVisible(section.depends_on, context) &&
              section.columns.some(col => col.some(field => shown(field, context))))) return false;
        return fieldVisible(tab.depends_on, context);
      });
    }, selectedTab);
  const legacyBody = details ?? (editDetails ? children : null);
  const legacyCustom = editDetails && isDetails && legacyBody != null && !onChange;
  const alerts = !editDetails ? children : null;

  if (isLoading && !tabs.length) return <Loading />;
  if (error) return <><ErrorBox error={error} />{editor}</>;

  return (
    <div className={`tm-form std-form-layout${className ? " " + className : ""}${doctype === "Customer" ? " customer-form" : ""}`}>
      <DocTabs tabs={tabs} active={active} onChange={onTab ?? setActive} />
      <div className="tm-form-tab-content">
        {alerts ? <div className="tm-form-alerts">{alerts}</div> : null}
        {editor && <div className="tm-specialized-editor" hidden={!isDetails}>{editor}</div>}
        {!name && doctype === "Work Order" && (isConnections ||
          ["job_card_tab", "material_request_tab", "stock_entry_tab"].includes(active)) ? (
          <div className="card cbody">{t("wo.saveToView")}</div>
        ) : isConnections ? (
          <ConnectionsPanel doctype={doctype} name={name} />
        ) : legacyCustom ? (
          <div className="tm-form-edit-body">{legacyBody}</div>
        ) : activeTab ? (
          <>
            {extras && isDetails ? <div className="tm-form-dashboard">{extras}</div> : null}
            {activeTab.fields.length || (!editor && !tabPanels?.[activeTab.id]) ? (
              <DeskTabPanel tab={activeTab} doc={context} onChange={onChange} disabled={disabled} />
            ) : null}
            {name && doctype === "Work Order" && <WorkOrderLinks name={name} tab={active} />}
            {after && isDetails ? <div className="tm-form-dashboard after">{after}</div> : null}
            {tabPanels?.[activeTab.id] ? (
              <div className="tm-form-dashboard after">{tabPanels[activeTab.id]}</div>
            ) : null}
          </>
        ) : null}
      </div>
      {name && isDetails && layout?.has_connections && !layout.tabs.some(tab => tab.is_connections) && (
        <ConnectionsPanel doctype={doctype} name={name} />
      )}
      {name && !isConnections ? <Attachments doctype={doctype} name={name} /> : null}
    </div>
  );
}
