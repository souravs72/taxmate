import { useRef } from "react";
import { useFrappePostCall } from "frappe-react-sdk";
import { useNavigate } from "react-router-dom";
import { availableAction, actionRequest } from "./lifecycle";
import { t } from "../../i18n/strings";
import { METHOD } from "../../lib/frappe";
import type { ListViewSpec } from "../../lib/listMeta";

type Props = {
  doctype: string;
  name: string;
  route: string;
  spec: ListViewSpec;
  doc?: Record<string, unknown>;
  disabled: boolean;
  setBusy: (value: boolean) => void;
  setError: (value: unknown) => void;
  saveDraft?: () => Promise<Record<string, unknown>>;
  refresh: () => Promise<unknown>;
};

export default function LifecycleAction({
  doctype, name, route, spec, doc, disabled, setBusy, setError, saveDraft, refresh,
}: Props) {
  const nav = useNavigate();
  const locked = useRef(false);
  const action = availableAction(doc?.docstatus, spec.permissions);
  // The SDK retains the initial RPC method across document status changes.
  type Result = { message: { name: string } };
  const submit = useFrappePostCall<Result>(METHOD.submit);
  const cancel = useFrappePostCall<Result>(METHOD.cancel);
  const amend = useFrappePostCall<Result>(METHOD.amend);
  if (!action || !doc?.modified || !spec.is_submittable) return null;
  const saveFirst = action === "submit" && !!saveDraft;
  const label = saveFirst ? "form.saveSubmit" : "inv." + action;
  const prompt = saveFirst ? "filing.savePrompt" : "filing." + action + "Prompt";

  async function run() {
    if (!action || disabled || locked.current || !window.confirm(t(prompt) + "\n" + name)) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      const current = saveFirst && saveDraft ? await saveDraft() : doc;
      const request = actionRequest(action, doctype, name, current?.modified);
      if (!request) throw new Error(t("filing.unavailable"));
      const result = await ({ submit, cancel, amend })[action].call(request);
      if (action === "amend") nav(route + "/" + encodeURIComponent(result.message.name));
      else await refresh();
    } catch (err) {
      setError(err);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return <button type="button" className={action === "cancel" ? "btn ghost" : "btn"}
    disabled={disabled} onClick={() => void run()}>{t(label)}</button>;
}
