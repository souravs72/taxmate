import { Link } from "react-router-dom";
import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function CtFilingList() {
  return (
    <>
    <nav style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <Link className="btn quiet" style={{ minHeight: 44 }} to="/ct-settings">{t("filing.settings")}</Link>
      <Link className="btn quiet" style={{ minHeight: 44 }} to="/ct-exemptions">{t("ct.exempt")}</Link>
    </nav>
    <DocList
      doctype={DT.ctFiling}
      routeBase="/ct-filings"
      title={t("ct.title")}
      searchPlaceholder={t("ct.search")}
      emptyLabel={t("ct.empty")}
    />
    </>
  );
}
