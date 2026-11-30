import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function PayrollEntryList() {
  return (
    <DocList
      doctype={DT.payrollEntry}
      routeBase="/payroll-entries"
      title={t("payroll.title")}
      newLabel={t("payroll.new")}
      searchPlaceholder={t("payroll.search")}
      emptyLabel={t("payroll.empty")}
    />
  );
}
