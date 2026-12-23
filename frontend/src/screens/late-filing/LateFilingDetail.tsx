import { RegisterBack, DocumentMeta } from "../../components/UaeDocument";
/**
 * Late filing notice detail.
 */
import { getLang } from "../../lib/i18n";
import { Link, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDoc } from "../../lib/resource";
import { t, tStatus } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

type Doc = {
  name: string; company?: string; obligation?: string; status?: string; due_date?: string;
  days_late?: number; source_doctype?: string; source_name?: string; guidance?: string;
};

function latePill(status?: string): string {
  if (status === "Overdue") return "p-overdue";
  if (status === "Due") return "p-warn";
  if (status === "Cleared") return "p-done";
  return "p-open";
}

export default function LateFilingDetail() {
  const { name = "" } = useParams();
  const { data, error, isLoading, mutate } = useDoc<Doc>(DT.lateFiling, name);
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const routes = new Map([[DT.ctFiling,"/ct-filings/"], [DT.vat201,"/vat-201/"], [DT.esrFiling,"/esr/"]] as [string,string][]);
  const target = routes.get(data.source_doctype || "");
  return (
    <>
      <PageHead
        eyebrow={<RegisterBack to="/late-filings" label={t("nav.lateFilings")} />}
        title={data.obligation ? tStatus(data.obligation) : t("nav.lateFilings")}
        actions={<><DocHistory doctype={DT.lateFiling} name={name} />
          {target && data.source_name && <Link className="btn" to={target+encodeURIComponent(data.source_name)}>
            {getLang()==="ar"?"فتح الإقرار":"Open filing"}</Link>}</>}
      >
        <DocumentMeta name={data.name} due={data.due_date}>
          {data.status && <Pill cls={latePill(data.status)}>{tStatus(data.status)}</Pill>}
        </DocumentMeta>
      </PageHead>

      <DocTabShell className="uae-read" doctype={DT.lateFiling} name={name} doc={data as unknown as Record<string, unknown>}>
      </DocTabShell>
    </>
  );
}
