import { ArrowLeft, CalendarDays } from "lucide-react";
import { getLang } from "../../lib/i18n";
import "./vat-return.css";
import FilingActions from "../../components/FilingActions";
import { Link, useParams } from "react-router-dom";

import { DT } from "../../lib/frappe";
import { useDoc } from "../../lib/resource";
import { date, money } from "../../lib/format";
import { t, tStatus } from "../../i18n/strings";
import { Card, ErrorBox, Loading, Pill, ReadRow, SumRow } from "../../components/ui";
import { PrintLangButtons } from "../../components/PrintLangButtons";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";
import { FormLayout } from "../../components/form";
import LineItems, { type LineField } from "../../components/LineItems";

type Box = {
  name?: string;
  box_no?: string;
  legend?: string;
  amount?: number;
  vat_amount?: number;
  is_subtotal?: number;
};

type Doc = {
  modified?: string;
  name: string;
  company?: string;
  period_start?: string;
  period_end?: string;
  filing_due_date?: string;
  status?: string;
  deadline_status?: string;
  company_trn?: string;
  vat_group?: string;
  tax_currency?: string;
  net_vat_due?: number;
  generated_on?: string;
  filed_on?: string;
  filed_by?: string;
  notes?: string;
  docstatus?: 0 | 1 | 2;
  boxes?: Box[];
};

function statusPill(status?: string): string {
  if (status === "Filed") return "p-done";
  if (status === "Reviewed") return "p-open";
  return "p-draft";
}

function deadlinePill(status?: string): string {
  if (status === "Overdue") return "p-overdue";
  if (status === "Due") return "p-warn";
  if (status === "Filed") return "p-done";
  return "p-open";
}

export default function Vat201Detail() {
  const { name = "" } = useParams();
  const ar = getLang() === "ar";
  const { data, error, isLoading, mutate } = useDoc<Doc>(DT.vat201, name);

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  const cur = data.tax_currency || "AED";
  const boxes = data.boxes ?? [];

  return (
    <>
      <header className="vat-return">
        <div className="vat-tools">
          <Link to="/vat-201"><ArrowLeft size={16} aria-hidden="true" />
            {ar ? "كل الإقرارات" : "All returns"}
          </Link>
          <DocHistory doctype={DT.vat201} name={name} />
          <PrintLangButtons doctype={DT.vat201} name={name} format="UAE VAT 201 Worksheet" />
        </div>
        <div className="vat-heading">
          <h1>
            {t("nav.vat201")}
            {data.period_start && data.period_end && (
              <span>{date(data.period_start)} – {date(data.period_end)}</span>
            )}
          </h1>
          <div className="vat-status">
            {data.status && <Pill cls={statusPill(data.status)}>{t(`v201.status.${data.status}`)}</Pill>}
            {data.deadline_status && data.deadline_status !== data.status &&
              <Pill cls={deadlinePill(data.deadline_status)}>{tStatus(data.deadline_status)}</Pill>}
          </div>
        </div>
        <div className="vat-meta">
          {data.filing_due_date && <span>
            <CalendarDays size={15} aria-hidden="true" />
            {t("v201.col.due")} <time dateTime={data.filing_due_date}>{date(data.filing_due_date)}</time>
          </span>}
          <bdi className="ordno">{data.name}</bdi>
        </div>
        <FilingActions doctype={DT.vat201} doc={data} refresh={mutate} />
      </header>
      <DocTabShell editDetails doctype={DT.vat201} name={name} doc={data as unknown as Record<string, unknown>}>
      <FormLayout
        aside={
          <Card title={t("v201.summary")}>
            <SumRow k={t("v201.col.net")} cls="total" currency={data.net_vat_due == null ? "" : cur} v={data.net_vat_due == null ? "—" : money(data.net_vat_due)} />
            <ReadRow k={t("v201.col.due")} v={date(data.filing_due_date)} />
            <ReadRow k={t("v201.generated")} v={data.generated_on ? date(data.generated_on) : "—"} />
            <ReadRow k={t("v201.filedOn")} v={data.filed_on ? date(data.filed_on) : "—"} />
            <ReadRow k={t("v201.filedBy")} v={data.filed_by || "—"} />
          </Card>
        }
      >
        <Card>
          <div className="fg">
            <ReadRow k={t("coa.company")} v={data.company || "—"} />
            <ReadRow k={t("v201.col.period")} v={`${date(data.period_start)} – ${date(data.period_end)}`} />
            <ReadRow k={t("v201.trn")} v={data.company_trn || "—"} />
            <ReadRow k={t("v201.group")} v={data.vat_group || "—"} />
          </div>
          {data.notes ? (
            <div>
              <ReadRow k={t("v201.notes")} v={data.notes} />
            </div>
          ) : null}
        </Card>
        {boxes.length > 0 ? (
          <Card title={t("v201.boxes")}>
            {/* The return's boxes are rendered as a flat four-column table —
                no row spans, no section rows, no totals row — so it converts
                like any other read-only line table. The legend names the row;
                the box number rides along beneath it on a card. */}
            <LineItems<Box>
              rows={boxes}
              collapse={false}
              fields={[
                {
                  key: "box", label: t("v201.box"), tdClass: "ordno",
                  render: (b) => <>{b.box_no || "—"}</>,
                },
                {
                  key: "legend", label: t("v201.legend"), slot: "title",
                  render: (b) => <>{b.legend || "—"}</>,
                },
                {
                  key: "amount", label: t("v201.amount"), slot: "primary", numeric: true,
                  render: (b) => <>{money(b.amount)}</>,
                },
                {
                  key: "vat", label: t("v201.vat"), slot: "primary", numeric: true,
                  render: (b) => <>{money(b.vat_amount)}</>,
                },
              ] as LineField<Box>[]}
            />
          </Card>
        ) : null}
      </FormLayout>
      </DocTabShell>
    </>
  );
}
