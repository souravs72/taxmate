import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function BankList() {
  return (
    <DocList
      doctype={DT.bank}
      routeBase="/banks"
      title={t("bank.title")}
      newLabel={t("bank.new")}
      searchPlaceholder={t("bank.search")}
      emptyLabel={t("bank.empty")}
    />
  );
}
