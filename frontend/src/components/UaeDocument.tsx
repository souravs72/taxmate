import type { ReactNode } from "react";
import { ArrowLeft, CalendarDays } from "lucide-react";
import { Link } from "react-router-dom";
import { date } from "../lib/format";
import { getLang } from "../lib/i18n";
import { t } from "../i18n/strings";
import "./uae-document.css";

export function RegisterBack({to, label}: {to: string; label: string}) {
  return <Link className="uae-back" to={to}>
    <ArrowLeft size={16} aria-hidden="true" />{label}
  </Link>;
}

export function DocumentMeta({name, due, children}: {
  name?: string; due?: string; children?: ReactNode;
}) {
  return <div className="uae-meta">
    {children}
    {due && <span>
      <CalendarDays size={15} aria-hidden="true" />
      {t("v201.col.due")} <time dateTime={due}>{date(due)}</time>
    </span>}
    {name && <bdi className="ordno">{name}</bdi>}
  </div>;
}

type ReturnHeaderProps = {
  to: string;
  title: string;
  doc: {name: string; period_start?: string; period_end?: string; filing_due_date?: string};
  status: ReactNode;
  tools: ReactNode;
  children: ReactNode;
};

export function ReturnHeader({to, title, doc, status, tools, children}: ReturnHeaderProps) {
  return <header className="uae-return">
    <div className="uae-tools">
      <RegisterBack to={to} label={getLang() === "ar" ? "كل الإقرارات" : "All returns"} />
      {tools}
    </div>
    <div className="uae-heading">
      <h1>{title}
        {doc.period_start && doc.period_end &&
          <span>{date(doc.period_start)} – {date(doc.period_end)}</span>}
      </h1>
      <div className="uae-status">{status}</div>
    </div>
    <DocumentMeta name={doc.name} due={doc.filing_due_date} />
    {children}
  </header>;
}
