import { useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

import { deskPayload } from "../lib/deskForm";
import { remainingTabs } from "../lib/editorFields";
import { canWrite } from "../lib/roles";
import { useSession } from "../lib/session";
import DocTabShell from "./DocTabShell";

type Values = Record<string, unknown>;

/** Keep changes local to one draft, even when React reuses the route component. */
export function useExtraFields() {
  const { key } = useLocation();
  const [state, setState] = useState<{ key: string; values: Values }>({ key, values: {} });
  const values = state.key === key ? state.values : {};
  function change(field: string, value: unknown) {
    setState(prev => ({ key, values: { ...(prev.key === key ? prev.values : {}), [field]: value } }));
  }
  return { values, change, payload: deskPayload(values) };
}

type Props = {
  doctype: string;
  name: string;
  doc: Values;
  managed: string[];
  extra: ReturnType<typeof useExtraFields>;
  busy: boolean;
  panels?: Record<string, ReactNode>;
  children: ReactNode;
};

export default function TransactionTabs({ doctype, name, doc, managed, extra, busy, panels, children }: Props) {
  const session = useSession();
  return (
    <DocTabShell
      key={JSON.stringify([doctype, name])}
      doctype={doctype}
      name={name}
      doc={{ company: session.company, ...doc, ...extra.values }}
      transformTabs={tabs => remainingTabs(tabs, managed)}
      onChange={extra.change}
      disabled={busy || !canWrite(session) || !!Number(doc.docstatus)}
      tabPanels={panels}
      editor={children}
    />
  );
}
