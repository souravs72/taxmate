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
import ConnectionsPanel from "./ConnectionsPanel";
import DeskTabPanel from "./DeskTabPanel";
import { Loading } from "./ui";

type Props = {
  doctype: string;
  name: string;
  doc?: Record<string, unknown> | null;
  extras?: ReactNode;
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
  doctype,
  name,
  doc,
  extras,
  after,
  editDetails = false,
  details,
  children,
  onChange,
  disabled,
  selectedTab, onTab, transformTabs,
  tabPanels,
}: Props) {
  const { tabs, active, setActive, activeTab, isConnections, isDetails, isLoading } =
    useDocLayout(doctype, transformTabs, selectedTab);
  const legacyBody = details ?? (editDetails ? children : null);
  const legacyCustom = editDetails && isDetails && legacyBody != null && !onChange;
  const alerts = !editDetails ? children : null;

  if (isLoading && !tabs.length) return <Loading />;

  return (
    <div className={`tm-form std-form-layout${doctype === "Customer" ? " customer-form" : ""}`}>
      <DocTabs tabs={tabs} active={active} onChange={onTab ?? setActive} />
      <div className="tm-form-tab-content">
        {alerts ? <div className="tm-form-alerts">{alerts}</div> : null}
        {isConnections ? (
          <ConnectionsPanel doctype={doctype} name={name} />
        ) : legacyCustom ? (
          <div className="tm-form-edit-body">{legacyBody}</div>
        ) : activeTab ? (
          <>
            {extras && isDetails ? <div className="tm-form-dashboard">{extras}</div> : null}
            {activeTab.fields.length || !tabPanels?.[activeTab.id] ? (
              <DeskTabPanel tab={activeTab} doc={doc} onChange={onChange} disabled={disabled} />
            ) : null}
            {after && isDetails ? <div className="tm-form-dashboard after">{after}</div> : null}
            {tabPanels?.[activeTab.id] ? (
              <div className="tm-form-dashboard after">{tabPanels[activeTab.id]}</div>
            ) : null}
          </>
        ) : null}
      </div>
      {name && !isConnections ? <Attachments doctype={doctype} name={name} /> : null}
    </div>
  );
}
