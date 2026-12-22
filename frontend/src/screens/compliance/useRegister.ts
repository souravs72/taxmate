import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useListViewSpec } from "../../lib/listMeta";
import { useDoc, useInsert, useSave } from "../../lib/resource";
import { canWrite } from "../../lib/roles";
import { useSession } from "../../lib/session";

export function useRegister(doctype: string, name: string, route: string) {
  const session = useSession();
  const nav = useNavigate();
  const { spec } = useListViewSpec(doctype);
  const isNew = name === "new";
  const existing = useDoc<Record<string, unknown>>(doctype, isNew ? undefined : name);
  const create = useInsert();
  const update = useSave();
  const saving = useRef(false);
  const revision = useRef<unknown>(undefined);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const editable = canWrite(session) && !!spec?.permissions?.[isNew ? "create" : "write"]
    && (isNew || (loaded && !Number(existing.data?.docstatus))) && !!session.company;

  async function save(ready: boolean, payload: Record<string, unknown>) {
    if (!editable || !ready || saving.current) return;
    saving.current = true;
    setBusy(true);
    setSaveError(null);
    try {
      if (isNew) {
        const doc = await create.createDoc(doctype, payload);
        nav(route + "/" + encodeURIComponent(String(doc.name)));
      } else {
        // Keep the version that was displayed, even if the cache revalidated during editing.
        await update.updateDoc(doctype, name, { ...payload, modified: revision.current });
        await existing.mutate();
        nav(route + "/" + encodeURIComponent(name));
      }
    } catch (err) {
      setSaveError(err);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return { session, nav, existing, isNew, editable, save, revision, loaded, setLoaded, busy, saveError };
}
