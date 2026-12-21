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
  comments: { by: string; when: string; text: string }[];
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
  const [write, setWrite] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const [done, setDone] = useState(false);
  const annotate = useFrappePostCall(METHOD.customerAnnotate);
  const collaborate = useFrappePostCall(METHOD.customerCollaborate);
  const busy = annotate.loading || collaborate.loading;
  const people = mode === "share" || mode === "assign";
  const timed = mode === "event" || mode === "remind";
  const actions = ["comment", "remind"];
  if (canEvent) actions.push("event");
  if (data.permissions.email) actions.push("email");
  if (data.permissions.write) actions.push("tag", "assign");
  if (data.permissions.share) actions.push("share");

  async function submit(action: string, value: string) {
    if (busy || !value.trim()) return;
    setFailure(null);
    setDone(false);
    try {
      if (["assign", "unassign", "share", "unshare"].includes(action)) {
        await collaborate.call({ action, name, user: value, write });
      } else {
        await annotate.call({ name, action, text: value, subject, recipient, when: when.replace("T", " ") });
      }
      setDone(true);
      setText("");
      setUser("");
      setWrite(false);
      setSubject("");
      setWhen("");
      await refresh();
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
        {entries("tags", "untag", data.permissions.write)}
        {entries("assigned", "unassign", data.permissions.write)}
        {entries("shared", "unshare", data.permissions.share)}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (mode !== "email" || window.confirm(t("cust.send") + " · " + recipient + "?"))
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
                      required
                      value={recipient}
                      onChange={(e) => setRecipient(e.target.value)}
                    />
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
        {data.comments.map((row, index) => (
          <p key={index}>
            <strong>{row.by}</strong> · {datetime(row.when)}
            <br />
            {row.text}
          </p>
        ))}
      </Card>
    </section>
  );
}
