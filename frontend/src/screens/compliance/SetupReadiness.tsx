import { useFrappeGetCall } from "frappe-react-sdk";
import { Link } from "react-router-dom";
import { Card, ErrorBox, Loading, PageHead } from "../../components/ui";
import { useSession } from "../../lib/session";
import { t } from "../../i18n/strings";

type Check = { key: string; label: string; help: string; ok: boolean };
type Checklist = { company: string; message: string; items: Check[] };

export default function SetupReadiness() {
  const { company, user } = useSession();
  const request = useFrappeGetCall<{ message: Checklist }>(
    "taxmate.uae.readiness.get_uae_readiness_checklist",
    { company },
    company && user ? JSON.stringify(["uae-readiness", user, company]) : null,
  );
  if (request.error) return <ErrorBox error={request.error} onRetry={() => request.mutate()} />;
  const data = request.data?.message;
  if (!company) return <Link className="btn ghost" to="/">{t("nav.dashboard")}</Link>;
  if (!data || data.company !== company) return <Loading />;
  const checks = [...data.items].sort((a, b) => Number(a.ok) - Number(b.ok));
  const done = checks.filter(check => check.ok).length;
  return (
    <>
      <PageHead title={t("od.readiness")} eyebrow={<Link className="btn quiet" to="/">{t("nav.dashboard")}</Link>}>
        <p className="sub">{company}</p>
      </PageHead>
      <Card bodyClass="">
        <div className="readiness-summary">
          <strong>{data.message}</strong>
          {!!checks.length && <span className="num">{done} / {checks.length}</span>}
        </div>
        <ul className="readiness-checks">
          {checks.map(check => (
            <li key={check.key}>
              <div>
                <strong>{check.label}</strong>
                {!check.ok && <p>{check.key === "uae_tax_settings" ? t("od.providerCheck") : check.help}</p>}
              </div>
              <span>{check.ok ? t("status.Completed") : t("status.Pending")}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
