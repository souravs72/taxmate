import { useState, type ReactNode } from "react";
import { useFrappeAuth } from "frappe-react-sdk";
import { ErrorBox, Loading } from "../../components/ui";
import { t } from "../../i18n/strings";
import { useSession } from "../../lib/session";
import Assignment from "./Assignment";

export default function AssignmentGate({ children }: { children: ReactNode }) {
  const { user, assignment_companies: companies } = useSession();
  const [selected, setSelected] = useState("");
  const { logout } = useFrappeAuth();
  if (!user) return <Loading />;
  if (!companies) return children;
  const company = companies.includes(selected) ? selected : companies[0];

  return <main className="page" style={{ maxWidth: 760, margin: "auto", padding: 20 }}>
    <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
      <h1>TaxMate</h1>
      <button className="btn" style={{ minHeight: 44 }} onClick={() => void logout()}>{t("common.logout")}</button>
    </header>
    {company ? <>
      <label style={{ display: "grid", gap: 8, marginBlock: 24 }}>
        {t("ca.company")}
        <select className="ctl" style={{ minHeight: 44, width: "100%", minWidth: 0 }} value={company}
          onChange={event => setSelected(event.target.value)}>
          {companies.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      <Assignment key={company} company={company} />
    </> : <ErrorBox error={{ message: t("team.denied") }} />}
  </main>;
}
