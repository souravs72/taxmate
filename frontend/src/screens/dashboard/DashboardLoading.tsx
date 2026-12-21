import { t } from "../../i18n/strings";

export default function DashboardLoading() {
  return (
    <div className="fin-loading" role="status" aria-busy="true">
      <span>{t("list.loading")}</span>
      <div className="fin-loading-summary" aria-hidden="true" />
      <div className="fin-pair" aria-hidden="true">
        <div className="fin-loading-panel" />
        <div className="fin-loading-panel" />
      </div>
    </div>
  );
}
