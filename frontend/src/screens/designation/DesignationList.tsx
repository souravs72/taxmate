import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function DesignationList() {
  return (
    <DocList
      doctype={DT.designation}
      routeBase="/designations"
      title={t("desig.title")}
      newLabel={t("desig.new")}
      searchPlaceholder={t("desig.search")}
      emptyLabel={t("desig.empty")}
    />
  );
}
