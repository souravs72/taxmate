import { useState } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { money } from "../../lib/format";
import { t } from "../../i18n/strings";
import { ageingBars, type PartyAgeing } from "./ageing";

type Ageing = { receivable: PartyAgeing | null; payable: PartyAgeing | null };
export const ageColors = [0, 1, 2, 3, 4].map(i => `var(--ca-age-${i})`);

export default function AgeingProfile({ ageing, currency, onOpen }: {
  ageing: Ageing; currency: string; onOpen: () => void;
}) {
  const [side, setSide] = useState<keyof Ageing>(ageing.receivable ? "receivable" : "payable");
  const [expanded, setExpanded] = useState<number | null>(null);
  const data = ageing[side];
  return (
    <section className="ca-panel ca-profile">
      <header>
        <h2>{t("ca.exposure")} <small>· {currency}</small></h2>
        <button type="button" className="ca-link" onClick={onOpen}>
          {t("ca.details")} <ArrowUpRight size={16} aria-hidden />
        </button>
      </header>
      <div className="ca-metrics" role="group" aria-label={t("cust.ageing")}>
        {(["receivable", "payable"] as const).map(key => {
          const value = ageing[key];
          return (
            <button key={key} type="button" aria-pressed={key === side} disabled={!value}
              onClick={() => { setSide(key); setExpanded(null); }}>
              {t(key === "receivable" ? "ar.title" : "ap.title")}
              {value ? <strong>{money(value.total.total)}</strong> : <small>{t("owner.unavailable")}</small>}
            </button>
          );
        })}
      </div>
      {!data || !data.parties ? <p className="ca-empty">{t(data ? "ad.age.none" : "fin.ageUnavailable")}</p> :
        <>
          <div className="ca-legend">
            <span>{t("ca.ageDays")}</span>
            {ageColors.map((color, i) => <span key={i}><i style={{ background: color }} />{t(`ad.age.${i}`)}</span>)}
          </div>
          <div className="ca-plot">
            {ageingBars(data).map((row, index) => {
              const label = row.label ?? t("ad.age.others").replace("{n}", String(data.others!.count));
              const open = expanded === index;
              return (
                <div key={row.party ?? "others"}>
                  <button className="ca-bar" type="button" aria-expanded={open} title={label}
                    onClick={() => setExpanded(open ? null : index)}>
                    <span>{label}</span>
                    <span className="ca-track" aria-hidden>
                      <span style={{ width: row.width + "%" }}>
                        {row.buckets.map((v, i) => v > 0 && <i key={i} style={{ flex: v * 100, background: ageColors[i] }} />)}
                      </span>
                    </span>
                    <b>{money(row.total)}</b>
                    <ChevronDown size={14} aria-hidden />
                  </button>
                  {open && <dl className="ca-breakdown">
                    {row.buckets.map((v, i) => (
                      <div key={i}><dt>{t(`ad.age.${i}`)}</dt><dd>{money(v)}</dd></div>
                    ))}
                  </dl>}
                </div>
              );
            })}
          </div>
        </>}
    </section>
  );
}
