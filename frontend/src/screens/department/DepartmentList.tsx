import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function DepartmentList() {
  return (
    <DocList
      doctype={DT.department}
      routeBase="/departments"
      title={t("dept.title")}
      newLabel={t("dept.new")}
      searchPlaceholder={t("dept.search")}
      emptyLabel={t("dept.empty")}
    />
  );
}
