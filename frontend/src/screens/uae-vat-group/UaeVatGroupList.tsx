import { useGroupCompanies } from "./useGroupCompanies";
import DocList from "../../components/DocList";
import { DT } from "../../lib/frappe";
import { t } from "../../i18n/strings";

export default function UaeVatGroupList() {
  const { canCreate } = useGroupCompanies();
  return (
    <DocList
      hideNew={!canCreate}
      doctype={DT.uaeVatGroup}
      routeBase="/uae-vat-groups"
      title={t("uvg.title")}
      newLabel={t("uvg.new")}
      emptyLabel={t("uvg.empty")}
    />
  );
}
