import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function Vat201List() {
  return (
    <>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
    <a className="btn ghost" href="/taxmate/vat-registration">{t("filing.registration")}</a>
    <a className="btn ghost" href="/taxmate/excise-filings">{t("filing.excise")}</a>
    </div>
    <DocList
      doctype={DT.vat201}
      routeBase="/vat-201"
      title={t("v201.title")}
      newLabel={t("v201.new")}
      searchPlaceholder={t("v201.search")}
      emptyLabel={t("v201.empty")}
    />
    </>
  );
}
