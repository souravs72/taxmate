import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function WPSSalaryFileList() {
  return (
    <DocList
      doctype={DT.wpsSalaryFile}
      routeBase="/wps-salary-files"
      title={t("wps.title")}
      newLabel={t("wps.new")}
      searchPlaceholder={t("wps.search")}
      emptyLabel={t("wps.empty")}
    />
  );
}
