import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function WPSAgentList() {
  return (
    <DocList
      doctype={DT.wpsAgent}
      routeBase="/wps-agents"
      title={t("wpsAgent.title")}
      newLabel={t("wpsAgent.new")}
      searchPlaceholder={t("wpsAgent.search")}
      emptyLabel={t("wpsAgent.empty")}
    />
  );
}
