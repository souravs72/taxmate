import { useState } from "react";
import { money } from "../../lib/format";
import { getLocale } from "../../lib/i18n";
import { t } from "../../i18n/strings";
import { scale } from "./financial";

type Series = { label: string; values: (number | null)[]; colour: string };
type Props = { embedded?: boolean; title: string; months: string[]; series: Series[]; unit: string; end: string };

export default function Performance({ embedded, title, months, series, unit, end }: Props) {
  const [range, setRange] = useState(12);
  const [index, setIndex] = useState<number | null>(null);
  const dates = months.slice(-range);
  const n = dates.length;
  const selected = Math.min(index ?? n - 1, n - 1);
  const rows = series.map((s) => ({ ...s, values: s.values.slice(-range) }));
  const ticks = scale(rows.flatMap((s) => s.values.filter((v): v is number => v != null)));
  const y = (v: number) => 178 - ((v - ticks[0]) / (ticks[ticks.length - 1] - ticks[0])) * 166;
  const fmt = (v: number | null) => (v == null ? "—" : unit === "%" ? v.toFixed(1) + "%" : money(v));
  const tick = new Intl.NumberFormat(getLocale(), { notation: "compact", maximumFractionDigits: 2 });
  const label = (i: number, full = false) =>
    new Date(dates[i] + "-01T00:00:00").toLocaleDateString(getLocale(), {
      month: "short",
      year: full ? "numeric" : undefined,
    });
  const x = (i: number) => ((i + 0.5) * 600) / n;
  const barWidth = 126 / n;
  const line = rows[rows.length - 1];
  const hasValues = n > 0 && rows.some((row) => row.values.some((value) => value != null));
  return (
    <section className="card fin-trend" aria-label={title}>
      <header>
        {!embedded && <h2>{title}</h2>}
        <div className="fin-legend">
          {rows.map((s, k) => (
            <span key={s.label}>
              <i className={k === rows.length - 1 ? "line" : ""} style={{ background: s.colour }} />
              {s.label}
            </span>
          ))}
          {(!embedded || unit === "%") && <b>{unit}</b>}
        </div>
        <div className="seg" role="group" aria-label={t("fin.history")}>
          {[3, 6, 12].map((m) => (
            <button
              type="button"
              key={m}
              aria-pressed={range === m}
              onClick={() => {
                setRange(m);
                setIndex(null);
              }}
            >
              {m}
              {t("fin.months")}
            </button>
          ))}
        </div>
      </header>
      {!hasValues ? (
        <p className="od-note">{t("fin.noHistory")}</p>
      ) : (
        <>
          <div className="fin-plot" dir="ltr">
            {ticks.map((v) => (
              <span className="fin-axis" key={v} style={{ top: y(v) / 1.9 + "%" }}>
                {tick.format(v)}
              </span>
            ))}
            <svg viewBox="0 0 600 190" preserveAspectRatio="none" aria-hidden="true">
              {ticks.map((v) => (
                <path
                  key={v}
                  d={`M0 ${y(v)}H600`}
                  stroke={v === 0 ? "var(--border-2)" : "var(--border)"}
                  strokeDasharray={v === 0 ? undefined : "4 4"}
                />
              ))}
              <rect
                x={(selected * 600) / n}
                width={600 / n}
                height="190"
                rx="6"
                fill="var(--ca-hover)"
                opacity=".66"
              />
              {rows
                .slice(0, -1)
                .map((s, k) =>
                  s.values.map(
                    (v, i) =>
                      v != null &&
                      v !== 0 && (
                        <rect
                          key={k + "-" + i}
                          x={x(i) + (k ? 2 : -barWidth - 2)}
                          y={Math.min(y(v), y(0))}
                          width={barWidth}
                          height={Math.abs(y(v) - y(0))}
                          rx="3"
                          fill={s.colour}
                        />
                      )
                  )
                )}
              <path
                d={line.values
                  .map((v, i) =>
                    v == null ? "" : `${line.values[i - 1] == null ? "M" : "L"}${x(i)} ${y(v)}`
                  )
                  .join(" ")}
                fill="none"
                stroke={line.colour}
                strokeWidth="3"
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
              {line.values.map(
                (v, i) =>
                  v != null && (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y(v)}
                      r={i === selected ? 5 : 3.5}
                      stroke="var(--surface)"
                      strokeWidth="2"
                      fill={line.colour}
                    />
                  )
              )}
            </svg>
            <div className="fin-months">
              {dates.map((key, i) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={i === selected}
                  aria-label={
                    label(i, true) + " · " + rows.map((s) => s.label + " " + fmt(s.values[i])).join(", ")
                  }
                  onMouseEnter={() => setIndex(i)}
                  onFocus={() => setIndex(i)}
                  onClick={() => setIndex(i)}
                >
                  {label(i)}
                </button>
              ))}
            </div>
          </div>
          <select
            className="ctl fin-inspect"
            aria-label={t("fin.history")}
            value={selected}
            onChange={(event) => setIndex(Number(event.target.value))}
          >
            {dates.map((key, i) => (
              <option key={key} value={i}>
                {label(i, true)}
              </option>
            ))}
          </select>
          <footer aria-live="polite">
            <strong>
              {selected === n - 1
                ? new Date(end + "T00:00:00").toLocaleDateString(getLocale(), {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                : label(selected, true)}
            </strong>
            {rows.map((s) => (
              <div key={s.label}>
                <span>{s.label}</span>
                <b dir="ltr">{fmt(s.values[selected])}</b>
              </div>
            ))}
          </footer>
        </>
      )}
    </section>
  );
}
