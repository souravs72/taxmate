import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function LeaveApplicationList() {
  return (
    <DocList
      doctype={DT.leaveApplication}
      routeBase="/leave-applications"
      title={t("leave.title")}
      newLabel={t("leave.new")}
      searchPlaceholder={t("leave.search")}
      emptyLabel={t("leave.empty")}
    />
  );
}
