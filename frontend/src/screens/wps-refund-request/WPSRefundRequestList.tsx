import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function WPSRefundRequestList() {
  return (
    <DocList
      doctype={DT.wpsRefundRequest}
      routeBase="/wps-refund-requests"
      title={t("wpsRefund.title")}
      newLabel={t("wpsRefund.new")}
      searchPlaceholder={t("wpsRefund.search")}
      emptyLabel={t("wpsRefund.empty")}
    />
  );
}
