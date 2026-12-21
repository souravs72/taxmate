import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import { METHOD } from "../lib/frappe";
import { t } from "../i18n/strings";

type Hit = { value: string; description?: string };

type MenuBox = { top?: number; bottom?: number; left: number; width: number; maxHeight: number };

/** Frappe link descriptions (e.g. address_display) ship HTML with <br>; show plain text. */
function plainDescription(raw?: string): string {
  if (!raw) return "";
  return raw
    .replace(/<br\s*\/?>/gi, ", ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s*,\s*,+/g, ",")
    .replace(/\s+/g, " ")
    .replace(/^[,\s]+|[,\s]+$/g, "")
    .trim();
}

function placeMenu(input: HTMLInputElement): MenuBox {
  const rect = input.getBoundingClientRect();
  const gap = 4;
  const below = window.innerHeight - rect.bottom - gap;
  const above = rect.top - gap;
  const openUp = below < 160 && above > below;
  const maxHeight = Math.max(96, Math.min(240, openUp ? above : below));
  return openUp
    ? { bottom: window.innerHeight - rect.top + gap, left: rect.left, width: rect.width, maxHeight }
    : { top: rect.bottom + gap, left: rect.left, width: rect.width, maxHeight };
}

/**
 * Link search via taxmate.api.resource.search_link (catalogued).
 * Do not list child tables or hit frappe.desk.search from the SPA.
 */
export default function LinkField({
  doctype,
  value,
  onChange,
  placeholder = t("search.placeholder"),
  disabled,
  filters,
  searchMethod = METHOD.searchLink,
  displayValue,
  id,
  required,
}: {
  doctype: string;
  value: string;
  onChange: (name: string) => void;
  placeholder?: string;
  disabled?: boolean;
  filters?: unknown;
  /** Closed-field label. The stored value is still ``value``. */
  searchMethod?: string;
  displayValue?: string;
  id?: string;
  required?: boolean;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [box, setBox] = useState<MenuBox | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const suppressClear = useRef(false);
  const activeReqId = useRef(0);
  const search = useFrappePostCall<{ message: Hit[] }>(searchMethod);
  const filterKey = JSON.stringify(filters ?? null);

  useEffect(() => {
    if (!open) return;
    setStatus("loading");
    const reqId = ++activeReqId.current;
    const handle = window.setTimeout(() => {
      search
        .call({ doctype, txt: q, page_length: 12, filters: filters ?? undefined })
        .then((r) => {
          if (reqId !== activeReqId.current) return;
          const rows = (r?.message ?? []).map((h) => ({
            ...h,
            description: plainDescription(h.description) || undefined,
          }));
          setHits(rows);
          setStatus("ready");
        })
        .catch(() => {
          if (reqId !== activeReqId.current) return;
          setHits([]);
          setStatus("error");
        });
    }, 220);
    return () => window.clearTimeout(handle);
    // search.call identity is unstable; filterKey stands in for filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, open, doctype, filterKey]);

  const showMenu = open && status !== "idle";

  useLayoutEffect(() => {
    if (!showMenu || !inputRef.current) return;
    const update = () => {
      if (inputRef.current) setBox(placeMenu(inputRef.current));
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [showMenu, hits]);

  return (
    <div>
      <input
        id={id}
        ref={inputRef}
        className="ctl"
        disabled={disabled}
        value={open ? q : (displayValue || value)}
        placeholder={placeholder}
        aria-required={required || undefined}
        aria-label={id ? undefined : (placeholder || doctype)}
        aria-expanded={showMenu}
        onFocus={() => { setQ(value); setOpen(true); }}
        onChange={(e) => {
          const next = e.target.value;
          setQ(next);
          setOpen(true);
          // An emptied link is written through, the same as Desk on blur.
          // Otherwise closing the menu paints the previous name again.
          if (!next.trim() && value) onChange("");
        }}
        onBlur={(e) => {
          const typed = e.currentTarget.value.trim();
          window.setTimeout(() => {
            setOpen(false);
            // A suggestion's mousedown sets this so the timeout cannot
            // clear a customer chosen after the field was emptied.
            if (suppressClear.current) {
              suppressClear.current = false;
              return;
            }
            if (!typed) {
              onChange("");
            } else if (typed !== value) {
              onChange(typed);
            }
          }, 180);
        }}
        autoComplete="off"
      />
      {showMenu && box && createPortal(
        <ul
          className="linkhits"
          role="listbox"
          style={{ top: box.top, bottom: box.bottom, left: box.left, width: box.width, maxHeight: box.maxHeight }}
        >
          {status === "loading" && <li className="linkhit"><span>{t("search.loading")}</span></li>}
          {status === "error" && <li className="linkhit"><span>{t("search.error")}</span></li>}
          {status === "ready" && hits.length === 0 && <li className="linkhit"><span>{t("search.empty")}</span></li>}
          {hits.map((h) => (
            <li key={h.value}>
              <button
                type="button"
                className="linkhit"
                onMouseDown={(e) => {
                  e.preventDefault();
                  suppressClear.current = true;
                }}
                onClick={() => { onChange(h.value); setQ(h.value); setOpen(false); }}
              >
                <b>{h.value}</b>
                {h.description && h.description !== h.value ? <span>{h.description}</span> : null}
              </button>
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </div>
  );
}
