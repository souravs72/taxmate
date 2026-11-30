import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function SalaryStructureList() {
  return (
    <DocList
      doctype={DT.salaryStructure}
      routeBase="/salary-structures"
      title={t("salstruct.title")}
      newLabel={t("salstruct.new")}
      searchPlaceholder={t("salstruct.search")}
      emptyLabel={t("salstruct.empty")}
    />
  );
}
