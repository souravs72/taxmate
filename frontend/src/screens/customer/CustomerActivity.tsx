import { useState } from "react";
import { useFrappePostCall } from "frappe-react-sdk";
import { Card, ErrorBox } from "../../components/ui";
import LinkField from "../../components/LinkField";
import { t } from "../../i18n/strings";
import { METHOD } from "../../lib/frappe";
import { datetime } from "../../lib/format";

export type Activity = {
  permissions: Record<string, boolean>;
  tags: string[];
  assigned: string[];
  shared: string[];
  comments: {
    by: string;
    when: string;
    kind: string;
    text: string;
    comment?: string;
    subject?: string;
    status?: string;
  }[];
  cursor: Record<string, number> | null;
  liked: boolean;
  following: boolean;
  can_follow: boolean;
  delete_comment: boolean;
};

type Props = {
  canEvent: boolean;
  name: string;
  data: Activity;
  refresh: () => Promise<unknown>;
  mode: string;
  setMode: (mode: string) => void;
  email: string;
};

export default function CustomerActivity({ canEvent, name, data, refresh, mode, setMode, email }: Props) {
  const [text, setText] = useState("");
  const [subject, setSubject] = useState("");
  const [recipient, setRecipient] = useState(email);
  const [when, setWhen] = useState("");
  const [user, setUser] = useState("");
  const [notify, setNotify] = useState(false);
  const [reshare, setReshare] = useState(false);
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [copySelf, setCopySelf] = useState(false);
  const [priority, setPriority] = useState("Medium");
  const [filter, setFilter] = useState("");
  const older = useFrappePostCall<{ message: Activity }>(METHOD.customerActivity);
  const [history, setHistory] = useState<{ first: Activity; pages: Activity[] }>();
  const pages = history?.first === data ? history.pages : [];
  const cursor = pages.length ? pages[pages.length - 1].cursor : data.cursor;
  const comments = [data, ...pages].flatMap((page) => page.comments);
  async function more() {
    if (!cursor || busy) return;
    setFailure(null);
    try {
      const res = await older.call({ name, cursor });
      setHistory({ first: data, pages: [...pages, res.message] });
    } catch (e) {
      setFailure(e);
    }
  }
  const personal = useFrappePostCall(METHOD.customerBatch);
  const [write, setWrite] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const [done, setDone] = useState(false);
  const annotate = useFrappePostCall(METHOD.customerAnnotate);
  const collaborate = useFrappePostCall(METHOD.customerCollaborate);
  const busy = older.loading || annotate.loading || collaborate.loading || personal.loading;
  const people = mode === "share" || mode === "assign";
  const timed = mode === "event" || mode === "remind";
  const actions = ["comment", "remind"];
  if (canEvent) actions.push("event");
  if (data.permissions.email) actions.push("email");
  if (data.permissions.write) actions.push("tag", "assign");
  if (data.permissions.share) actions.push("share");

  async function submit(action: string, value: string, comment?: string) {
    if (busy || !value.trim()) return;
    setFailure(null);
    setDone(false);
    try {
      if (["like", "unlike", "follow", "unfollow"].includes(action)) {
        await personal.call({ action, names: [name] });
      } else if (["assign", "unassign", "share", "unshare"].includes(action)) {
        await collaborate.call({
          action,
          name,
          user: value,
          write,
          notify,
          reshare,
          description: text,
          priority,
          due: when,
        });
      } else {
        await annotate.call({
          name,
          action,
          text: value,
          subject,
          recipient,
          comment,
          cc,
          bcc,
          copy_self: copySelf,
          when: when.replace("T", " "),
        });
      }
      await refresh();
      setDone(true);
      if (action !== mode) return;
      setNotify(false);
      setReshare(false);
      setCc("");
      setBcc("");
      setCopySelf(false);
      setText("");
      setUser("");
      setWrite(false);
      setSubject("");
      setWhen("");
    } catch (e) {
      setFailure(e);
    }
  }

  function entries(key: "tags" | "assigned" | "shared", action: string, canRemove: boolean) {
    return (
      data[key].length > 0 && (
        <p>
          {t("cust." + key)} ·{" "}
          {data[key].map((value) =>
            canRemove ? (
              <button
                type="button"
                key={value}
                className="btn ghost"
                disabled={busy}
                aria-label={t("common.remove") + " " + value}
                onClick={() => {
                  if (window.confirm(t("common.remove") + " " + value + "?")) void submit(action, value);
                }}
              >
                {value} ×
              </button>
            ) : (
              <span key={value}>{value} </span>
            )
          )}
        </p>
      )
    );
  }

  return (
    <section id="customer-activity" className="customer-activity">
      <Card title={t("cust.activity")}>
        <div className="cust-tools">
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            aria-pressed={data.liked}
            onClick={() => void submit(data.liked ? "unlike" : "like", name)}
          >
            {t(data.liked ? "cust.unlike" : "cust.like")}
          </button>
          {(data.can_follow || data.following) && (
            <button
              type="button"
              className="btn ghost"
              disabled={busy}
              onClick={() => void submit(data.following ? "unfollow" : "follow", name)}
            >
              {t(data.following ? "cust.unfollow" : "cust.follow")}
            </button>
          )}
        </div>
        {entries("tags", "untag", data.permissions.write)}
        {entries("assigned", "unassign", data.permissions.write)}
        {entries("shared", "unshare", data.permissions.share)}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (
              mode !== "email" ||
              window.confirm(t("cust.send") + " · " + [recipient, cc, bcc].filter(Boolean).join(", ") + "?")
            )
              void submit(mode, people ? user : text);
          }}
        >
          <select
            className="ctl"
            aria-label={t("m.actions")}
            value={mode}
            disabled={busy}
            onChange={(e) => {
              setMode(e.target.value);
              setText("");
              setDone(false);
              setFailure(null);
            }}
          >
            {actions.map((action) => (
              <option key={action} value={action}>
                {t("cust." + (action === "email" ? "emailAction" : action))}
              </option>
            ))}
          </select>
          {people ? (
            <>
              <label>
                {t("cust.user")}
                <LinkField doctype="User" searchMethod={METHOD.customerLookup} value={user} onChange={setUser} />
              </label>
              {mode === "assign" && (
                <>
                  <label>
                    {t("cust.due")}
                    <input className="ctl" type="date" value={when} onChange={(e) => setWhen(e.target.value)} />
                  </label>
                  <label>
                    {t("cust.priority")}
                    <select className="ctl" value={priority} onChange={(e) => setPriority(e.target.value)}>
                      {["Low", "Medium", "High"].map((v) => (
                        <option key={v} value={v}>
                          {t("cust." + v)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("cust.description")}
                    <textarea className="ctl" value={text} onChange={(e) => setText(e.target.value)} />
                  </label>
                </>
              )}
              {mode === "share" && (
                <>
                  <label>
                    <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />{" "}
                    {t("cust.notify")}
                  </label>
                  <label>
                    <input type="checkbox" checked={reshare} onChange={(e) => setReshare(e.target.checked)} />{" "}
                    {t("cust.reshare")}
                  </label>
                </>
              )}
              {mode === "share" && (
                <label>
                  <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} />{" "}
                  {t("cust.write")}
                </label>
              )}
            </>
          ) : (
            <>
              {timed && (
                <label>
                  {t("cust.when")}
                  <input
                    type="datetime-local"
                    className="ctl"
                    required
                    value={when}
                    onChange={(e) => setWhen(e.target.value)}
                  />
                </label>
              )}
              {mode === "email" && (
                <>
                  <label>
                    {t("cust.email")}
                    <input
                      className="ctl"
                      type="email"
                      multiple
                      required
                      value={recipient}
                      onChange={(e) => setRecipient(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("cust.cc")}
                    <input
                      type="email"
                      multiple
                      className="ctl"
                      value={cc}
                      onChange={(e) => setCc(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("cust.bcc")}
                    <input
                      type="email"
                      multiple
                      className="ctl"
                      value={bcc}
                      onChange={(e) => setBcc(e.target.value)}
                    />
                  </label>
                  <label>
                    <input type="checkbox" checked={copySelf} onChange={(e) => setCopySelf(e.target.checked)} />{" "}
                    {t("cust.self")}
                  </label>
                  <label>
                    {t("cust.subject")}
                    <input className="ctl" required value={subject} onChange={(e) => setSubject(e.target.value)} />
                  </label>
                </>
              )}
              <textarea
                className="ctl"
                aria-label={t("cust." + mode)}
                required
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setDone(false);
                }}
              />
            </>
          )}
          <button type="submit" className="btn" disabled={busy || !(people ? user : text.trim())}>
            {t(mode === "email" ? "cust.send" : "cust." + mode)}
          </button>
        </form>
        {done && <p role="status">{t("form.saved")}</p>}
        {!!failure && <ErrorBox error={failure} />}
        <label>
          {t("cust.activityFilter")}
          <select className="ctl" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{t("cust.All")}</option>
            {[...new Set(comments.map((c) => c.kind))].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        {comments
          .filter((c) => !filter || c.kind === filter)
          .map((row, index) => (
            <article className="customer-log" key={index}>
              <strong>{row.kind}</strong> · {row.by} · {datetime(row.when)} {row.status}
              {row.subject && <h4>{row.subject}</h4>}
              <p>{row.text}</p>
              {row.comment && (
                <div className="cust-tools">
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={busy}
                    onClick={() => {
                      const next = window.prompt(t("cust.edit"), row.text);
                      if (next?.trim()) void submit("edit", next, row.comment);
                    }}
                  >
                    {t("cust.edit")}
                  </button>
                  {data.delete_comment && (
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(t("cust.deleteComment")))
                          void submit("delete_comment", row.comment!, row.comment);
                      }}
                    >
                      {t("cust.delete")}
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        {cursor && (
          <button type="button" className="btn ghost" disabled={busy} onClick={more}>
            {t("cust.more")}
          </button>
        )}
      </Card>
    </section>
  );
}
