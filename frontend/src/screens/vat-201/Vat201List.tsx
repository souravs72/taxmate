import { Link } from "react-router-dom";
import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function Vat201List() {
  return (
    <DocList
      doctype={DT.vat201}
      routeBase="/vat-201"
      title={t("v201.title")}
      newLabel={t("v201.new")}
      searchPlaceholder={t("v201.search")}
      emptyLabel={t("v201.empty")}
      related={
        <>
          <Link to="/vat-registration">{t("filing.registration")}</Link>
          <Link to="/excise-filings">{t("filing.excise")}</Link>
        </>
      }
    />
  );
}
