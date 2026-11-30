import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function SalaryComponentList() {
  return (
    <DocList
      doctype={DT.salaryComponent}
      routeBase="/salary-components"
      title={t("salcomp.title")}
      newLabel={t("salcomp.new")}
      searchPlaceholder={t("salcomp.search")}
      emptyLabel={t("salcomp.empty")}
    />
  );
}
