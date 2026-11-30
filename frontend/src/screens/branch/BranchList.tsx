import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function BranchList() {
  return (
    <DocList
      doctype={DT.branch}
      routeBase="/branches"
      title={t("branch.title")}
      newLabel={t("branch.new")}
      searchPlaceholder={t("branch.search")}
      emptyLabel={t("branch.empty")}
    />
  );
}
