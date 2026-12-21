import { Card } from "../../components/ui";
import { t } from "../../i18n/strings";

export default function PricingHelp() {
  return <Card title={t("nav.pricingRules")}>
    <p>{t("pricing.helpRate")}</p>
    <p>{t("pricing.helpPriority")}</p>
  </Card>;
}
