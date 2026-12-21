import { useFrappeGetCall } from "frappe-react-sdk";
import { Card, ErrorBox, Loading } from "../../components/ui";
import { t } from "../../i18n/strings";
import { datetime } from "../../lib/format";

type Activity = { name: string; subject?: string; description?: string; status?: string; starts_on?: string; date?: string };
type Note = { name: string; note: string; added_by?: string; added_on?: string };

function plain(value?: string) {
  return value?.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").trim();
}

export function LeadActivities({ name }: { name: string }) {
  const { data, error, isLoading, mutate } = useFrappeGetCall<{ message: Record<string, Activity[]> }>(
    "erpnext.crm.utils.get_open_activities", { ref_doctype: "Lead", ref_docname: name }
  );
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => void mutate()} />;
  const groups = data?.message || {};
  return <Card title={t("sod.activity")}>
    {!Object.values(groups).some(rows => rows.length) && <p>{t("ad.activity.none")}</p>}
    {["tasks", "events", "tasks_history", "events_history"].map(group =>
      groups[group]?.map(row => (
        <p key={group + row.name}>
          <a href={"/desk/" + (group.startsWith("tasks") ? "todo" : "event") + "/" + encodeURIComponent(row.name)}>
            {row.subject || plain(row.description) || row.name}
          </a>
          {" · "}{[row.status, row.starts_on || row.date].filter(Boolean).join(" · ")}
        </p>
      ))
    )}
  </Card>;
}

export function LeadNotes({ notes = [] }: { notes?: Note[] }) {
  return <Card title={t("ubd.col.notes")}>
    {!notes.length && <p>{t("list.emptyGeneric")}</p>}
    {notes.map(row => <p key={row.name}>
      {row.added_by} {row.added_on && datetime(row.added_on)}<br />{plain(row.note)}
    </p>)}
  </Card>;
}
