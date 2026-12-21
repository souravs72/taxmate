import { useFrappeGetCall } from "frappe-react-sdk";
import { Link } from "react-router-dom";
import { Card, ErrorBox, Loading } from "../../components/ui";
import { t } from "../../i18n/strings";
import { DT } from "../../lib/frappe";
import { useListViewSpec } from "../../lib/listMeta";
import { canWrite } from "../../lib/roles";
import { useSession } from "../../lib/session";

type Price = {
  name: string;
  price_list: string;
  currency: string;
  price_list_rate: number;
  uom: string;
  customer?: string;
  supplier?: string;
  buying: number;
  selling: number;
  valid_upto?: string;
};

export default function ItemPrices({ item, uom }: { item: string; uom: string }) {
  const session = useSession();
  const { spec } = useListViewSpec(DT.itemPrice);
  const { data, error, isLoading, mutate } = useFrappeGetCall<{
    message: { prices: Price[]; has_more: boolean };
  }>("erpnext.stock.doctype.item.item.get_item_prices", { item_code: item });
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => void mutate()} />;
  const prices = data?.message?.prices || [];
  return <Card title={t("pl.prices")}>
    {canWrite(session) && spec?.permissions?.create && (
      <Link className="btn" to={"/item-prices/new?" + new URLSearchParams({ item_code: item, uom })}>
        {t("list.new")}
      </Link>
    )}
    {!prices.length && <p>{t("pl.noPrices")}</p>}
    {prices.map(row => (
      <p key={row.name}>
        <Link to={"/item-prices/" + encodeURIComponent(row.name)}>{row.price_list}</Link>
        {" · "}{[row.buying && t("pl.col.buying"), row.selling && t("pl.col.selling"),
          row.currency + " " + row.price_list_rate, row.uom, row.customer, row.supplier, row.valid_upto]
          .filter(Boolean).join(" · ")}
      </p>
    ))}
    {data?.message?.has_more && <a href={"/desk/item-price?item_code=" + encodeURIComponent(item)}>{t("cust.more")}</a>}
  </Card>;
}
