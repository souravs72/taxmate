import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function AttendanceList() {
  return (
    <DocList
      doctype={DT.attendance}
      routeBase="/attendances"
      title={t("att.title")}
      newLabel={t("att.new")}
      searchPlaceholder={t("att.search")}
      emptyLabel={t("att.empty")}
    />
  );
}
