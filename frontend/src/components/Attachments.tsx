/**
 * Attachments strip under a saved document, like Desk's form sidebar "Attachments".
 * Callers: DocTabShell (every saved sidebar DocType). Hidden where Desk hides the
 * sidebar (DocType hide_toolbar); the add button stops at max_attachments.
 * API: METHOD.attachments (list), METHOD.attachmentsUpload, METHOD.attachmentsRemove.
 * A scanned invoice shows its source file here once the draft is created.
 */
import { useId, useRef, useState } from "react";
import { useFrappeGetCall } from "frappe-react-sdk";

import { t } from "../i18n/strings";
import { METHOD, readableError } from "../lib/frappe";
import { apiFetch } from "../mobile/http";

type FileRow = {
  name: string;
  file_name?: string | null;
  file_url?: string | null;
  is_private?: 0 | 1;
  file_size?: number | null;
};

type Payload = { files: FileRow[]; can_attach: boolean; can_remove?: boolean; hidden?: boolean };

function sizeLabel(bytes?: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Site files (/files, /private/files) or http(s) links, as Desk attaches them; never javascript: and the like. */
function safeFileUrl(url?: string | null): string {
  return url && /^(\/(private\/)?files\/|https?:\/\/)/i.test(url) ? url : "#";
}

async function post(path: string, body: BodyInit, json = false): Promise<void> {
  const headers: Record<string, string> = { "X-Frappe-CSRF-Token": window.csrf_token || "" };
  if (json) headers["Content-Type"] = "application/json";
  const res = await apiFetch(path, { method: "POST", headers, body });
  if (res.ok) return;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON error page */
  }
  throw new Error(readableError(data).join(" ").trim() || t("attach.failed"));
}

export default function Attachments({ doctype, name }: { doctype: string; name: string }) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data, mutate, isLoading, error: loadError } = useFrappeGetCall<{ message: Payload }>(
    METHOD.attachments,
    { doctype, name },
    `attachments-${doctype}-${name}`,
  );
  const files = data?.message?.files ?? [];
  const canAttach = !!data?.message?.can_attach;
  const canRemove = !!data?.message?.can_remove;

  async function attach(list: FileList | null) {
    const file = list?.[0];
    if (!file || busy) return;
    setBusy("upload");
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file, file.name);
      body.append("doctype", doctype);
      body.append("name", name);
      await post(`/api/method/${METHOD.attachmentsUpload}`, body);
      await mutate();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("attach.failed"));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(row: FileRow) {
    if (busy) return;
    if (!window.confirm(t("attach.confirmRemove").replace("{0}", row.file_name || row.name))) return;
    setBusy(row.name);
    setError(null);
    try {
      await post(
        `/api/method/${METHOD.attachmentsRemove}`,
        JSON.stringify({ doctype, name, file: row.name }),
        true,
      );
      await mutate();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("attach.failed"));
    } finally {
      setBusy(null);
    }
  }

  if (data?.message?.hidden) return null;

  return (
    <section className="tm-attachments" aria-labelledby={`${inputId}-title`} aria-busy={!!busy || isLoading}>
      <div className="tm-attachments-head">
        <h3 id={`${inputId}-title`}>
          {t("attach.title")}
          <span className="tm-attachments-count">{files.length}</span>
        </h3>
        {canAttach ? (
          <>
            <input
              ref={input}
              id={inputId}
              type="file"
              className="visually-hidden"
              onChange={(e) => void attach(e.target.files)}
              disabled={!!busy}
            />
            <label htmlFor={inputId} className={`btn ghost sm${busy ? " disabled" : ""}`}>
              {busy === "upload" ? t("attach.uploading") : t("attach.attach")}
            </label>
          </>
        ) : null}
      </div>
      {error ? <p className="tm-attachments-error" role="alert">{error}</p> : null}
      <div className="tm-attachments-body">
      {loadError ? (
        <p className="tm-attachments-error" role="alert">
          {readableError(loadError).join(" ").trim() || t("attach.failed")}
        </p>
      ) : isLoading && !files.length ? (
        <p className="tm-attachments-empty">{t("attach.loading")}</p>
      ) : files.length === 0 ? (
        <p className="tm-attachments-empty">{t("attach.none")}</p>
      ) : (
        <ul className="tm-attachments-list">
          {files.map((row) => (
            <li key={row.name}>
              <a href={safeFileUrl(row.file_url)} target="_blank" rel="noopener noreferrer" className="tm-attachment-link">
                <span className="tm-attachment-name">{row.file_name || row.name}</span>
                {row.is_private ? <span className="tm-attachment-lock">{t("attach.private")}</span> : null}
                <span className="tm-attachment-size">{sizeLabel(row.file_size)}</span>
              </a>
              {canRemove ? (
                <button
                  type="button"
                  className="btn quiet sm tm-attachment-remove"
                  aria-label={t("attach.remove").replace("{0}", row.file_name || row.name)}
                  disabled={!!busy}
                  onClick={() => void remove(row)}
                >
                  {busy === row.name ? "…" : "×"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      </div>
    </section>
  );
}
