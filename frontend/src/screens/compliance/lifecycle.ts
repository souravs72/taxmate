export type Action = "submit" | "cancel" | "amend";

export function availableAction(docstatus: unknown, allowed?: Record<string, boolean>): Action | null {
  const action = docstatus === 0 ? "submit" : docstatus === 1 ? "cancel" : docstatus === 2 ? "amend" : null;
  return action && allowed?.[action] ? action : null;
}

export function actionRequest(action: Action, doctype: string, name: string, revision: unknown) {
  if (!name || !doctype || typeof revision !== "string" || !revision.trim()) return null;
  const identity = { doctype, name, modified: revision };
  return action === "submit" ? { doc: identity } : identity;
}
