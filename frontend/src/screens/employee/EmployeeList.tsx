import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function EmployeeList() {
  return (
    <DocList
      doctype={DT.employee}
      routeBase="/employees"
      title={t("emp.title")}
      newLabel={t("emp.new")}
      searchPlaceholder={t("emp.search")}
      emptyLabel={t("emp.empty")}
    />
  );
}
