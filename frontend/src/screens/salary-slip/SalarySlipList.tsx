import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function SalarySlipList() {
  return (
    <DocList
      doctype={DT.salarySlip}
      routeBase="/salary-slips"
      title={t("slip.title")}
      newLabel={t("slip.new")}
      searchPlaceholder={t("slip.search")}
      emptyLabel={t("slip.empty")}
    />
  );
}
