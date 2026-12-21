import { MessageCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFrappePostCall } from "frappe-react-sdk";

import { t } from "../i18n/strings";
import { getSiteName, getSocketPort, readableError } from "../lib/frappe";
import { useSession } from "../lib/session";
import { isNative } from "../mobile/platform";
import "./flow-chat.css";

type Panel = { session: string; js: string; css: string };
type Island = {
  unmount(): void;
  update(props: { path: string; asked: string }): void;
};

export default function FlowChat() {
  const session = useSession();
  const { call } = useFrappePostCall<{ message: Panel }>("taxmate.api.client_support.open_panel");
  const { call: newChat } = useFrappePostCall<{ message: string }>("taxmate.api.client_support.start");
  const { call: sendPage } = useFrappePostCall("taxmate.api.client_support.page_result");
  const activeChat = useRef("");
  const disconnect = useRef<() => void>();
  const trigger = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const island = useRef<Island>();
  const loading = useRef(false);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => {
    disconnect.current?.();
    island.current?.unmount();
  }, []);

  async function onNavigate(path: string) {
    if (path.startsWith("/s/")) {
      activeChat.current = path.slice(3);
      return;
    }
    if (path !== "/" || !island.current || !activeChat.current) return;
    // Flow's + normally returns to the site's general agent. Stay with this company.
    activeChat.current = "";
    try {
      const response = await newChat({ company: session.company });
      if (!activeChat.current) island.current?.update({ path: "/s/" + response.message, asked: response.message });
    } catch (e) {
      setError(readableError(e).join(" "));
    }
  }

  function minimize() {
    setOpen(false);
    trigger.current?.focus();
  }

  async function show() {
    setOpen(true);
    const el = target.current;
    if (!el || loading.current || island.current) return;
    loading.current = true;
    setError("");
    try {
      const { message } = await call({ company: session.company });
      if (!el.isConnected) return;
      // The app host keeps its own browser history. Flow uses its memory router.
      Object.assign(window, { socketio_port: getSocketPort() });
      const [{ mount }, { io }] = await Promise.all([
        import(/* @vite-ignore */ message.js),
        import("socket.io-client"),
      ]);
      if (!el.isConnected) return;
      const handle: Island = await mount(el, {
        host: {
          locale: document.documentElement.lang,
          user: session.user,
          base_url: window.location.origin,
          navigate: (url: string) => window.open(url, "_blank", "noopener"),
        },
        styles: [message.css],
        props: { panel: "app", path: "/s/" + message.session, asked: message.session, onClose: minimize, onNavigate },
      });
      if (!el.isConnected) return handle.unmount();
      island.current = handle;
      const { protocol, hostname, port, origin } = window.location;
      const endpoint = port && getSocketPort() ? protocol + "//" + hostname + ":" + getSocketPort() : origin;
      const socket = io(endpoint + "/" + (getSiteName() || hostname), { withCredentials: true });
      disconnect.current = () => socket.disconnect();
      socket.on("taxmate:inspect_page", async ({ session: id, token }) => {
        if (id !== activeChat.current || !token || el.closest("[hidden]")) return;
        const page = document.getElementById("taxmate-main");
        if (!page) return;
        try {
          // Only forward the dashboard filters, never the full query string or input values.
          const filters = new URLSearchParams(window.location.search);
          await sendPage({
            period: filters.get("period") || "month",
            cost_center: filters.get("cc") || "",
            session: id, token,
            path: window.location.pathname.replace(/^\/taxmate(?=\/|$)/, ""),
            text: page.innerText.slice(0, 3000),
          });
        } catch (e) {
          setError(readableError(e).join(" "));
        }
      });
      setReady(true);
    } catch (e) {
      setError(readableError(e).join(" "));
    } finally {
      loading.current = false;
    }
  }

  if (!session.client_support || isNative()) return null;
  return <>
    <button ref={trigger} type="button" className="iconbtn bordered tm-flow-trigger"
      aria-label={t("user.clientSupport")} title={t("user.clientSupport")}
      aria-expanded={open} aria-controls="tm-flow" onClick={() => open ? minimize() : void show()}>
      <MessageCircle size={19} aria-hidden />
    </button>
    {createPortal(
      <aside id="tm-flow" hidden={!open} aria-label={t("user.clientSupport")}
        onKeyDown={event => {
          if (event.key === "Escape" && !event.defaultPrevented) minimize();
        }}>
        {!ready && <div className="tm-flow-progress">
          <button className="iconbtn" type="button" onClick={minimize} aria-label={t("flow.minimize")}><X size={18} /></button>
          {error ? <><p role="alert">{error}</p>
            <button className="btn" type="button" onClick={() => void show()}>{t("flow.retry")}</button></>
            : <p role="status">{t("user.openingSupport")}</p>}
        </div>}
        {ready && error && <button className="btn tm-flow-alert" onClick={() => setError("")}>{error} ×</button>}
        <div className="tm-flow-mount" ref={target} />
      </aside>, document.body,
    )}
  </>;
}
