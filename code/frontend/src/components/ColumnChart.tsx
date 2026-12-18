import { useState, type KeyboardEvent } from "react";

import { card } from "./ui";

export interface Series<T> {
  label: string;
  color: string;
  value: (row: T) => number;
}

/** Round steps (1, 2 or 5 × a power of ten) up to at least the highest value. */
function ticks(max: number, whole: boolean): number[] {
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  let step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? rough;
  if (whole) step = Math.max(1, Math.ceil(step));
  const count = Math.ceil(max / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}

/** A column per day, stacked when there are more series. Hover, tap or use the arrow keys for the
 * numbers of one day. */
export function ColumnChart<T>({ title, headline, data, series, id, short, long, format, empty, total, whole = false }: {
  title: string;
  headline?: string; // the total, above the chart
  data: T[];
  series: Series<T>[];
  id: (row: T) => string;
  short: (row: T) => string; // under the axis
  long: (row: T) => string; // in the tooltip
  format: (value: number) => string;
  empty: string;
  total: string;
  whole?: boolean; // counts: no half steps on the axis
}) {
  const [active, setActive] = useState<number | null>(null);
  const sum = (row: T) => series.reduce((n, s) => n + s.value(row), 0);
  const max = Math.max(...data.map(sum));
  const steps = max > 0 ? ticks(max, whole) : [];
  const top = steps[steps.length - 1];
  const every = Math.ceil(data.length / 6); // at most about six dates under the axis
  const row = active === null ? undefined : data[active];

  function onKeyDown(e: KeyboardEvent) {
    const last = data.length - 1;
    const now = active ?? last;
    const next = { ArrowLeft: Math.max(0, now - 1), ArrowRight: Math.min(last, now + 1), Home: 0, End: last }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setActive(next);
  }

  return (
    <section className={`${card} min-w-0 p-6`}>
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 className="font-semibold">{title}</h2>
        {headline && max > 0 && <p className="text-xl font-semibold">{headline}</p>}
        {series.length > 1 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {series.map((s) => (
              <li key={s.label} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
                {s.label}
              </li>
            ))}
          </ul>
        )}
      </div>
      {max === 0 ? (
        <p className="flex h-44 items-center justify-center text-center text-sm text-muted">{empty}</p>
      ) : (
        <div className="flex gap-3">
          {/* The axis takes the width of its widest label. */}
          <div aria-hidden className="relative h-44 text-right text-xs text-muted tabular-nums">
            {steps.map((n) => (
              <span key={n} className="absolute right-0 translate-y-1/2 whitespace-nowrap" style={{ bottom: `${(n / top) * 100}%` }}>{format(n)}</span>
            ))}
            <span className="invisible whitespace-nowrap">{steps.map(format).reduce((a, b) => (b.length > a.length ? b : a))}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div role="group" tabIndex={0} aria-label={title} onKeyDown={onKeyDown}
              onFocus={(e) => e.target.matches(":focus-visible") && setActive((a) => a ?? data.length - 1)} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}
              className="relative h-44 rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lavender">
              {steps.map((n) => (
                <div key={n} className={`absolute inset-x-0 h-px ${n === 0 ? "bg-muted/50" : "bg-line"}`} style={{ bottom: `${(n / top) * 100}%` }} />
              ))}
              <div className="absolute inset-0 flex">
                {data.map((d, i) => {
                  let below = 0;
                  const parts = series.filter((s) => s.value(d) > 0);
                  return (
                    <div key={id(d)} onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)}
                      className={`flex h-full flex-1 justify-center px-px transition-colors ${active === i ? "bg-ink/5" : ""}`}>
                      <div className="relative h-full w-full max-w-6">
                        {parts.map((s, p) => {
                          const bottom = (below / top) * 100;
                          below += s.value(d);
                          const last = p === parts.length - 1;
                          return (
                            <div key={s.label} className={`absolute inset-x-0 min-h-px ${last ? "rounded-t-sm" : ""}`}
                              // 2px of white between the parts of a column
                              style={{ background: s.color, bottom: `${bottom}%`, height: `calc(${(s.value(d) / top) * 100}% - ${last ? 0 : 2}px)` }} />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
              {row !== undefined && active !== null && (
                <div role="status" className="pointer-events-none absolute bottom-full z-10 mb-2 w-max max-w-64 rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-lg"
                  style={active < data.length / 2
                    ? { left: `${(active / data.length) * 100}%` }
                    : { right: `${((data.length - 1 - active) / data.length) * 100}%` }}>
                  <p className="mb-1 font-medium">{long(row)}</p>
                  {series.map((s) => (
                    <p key={s.label} className="flex items-center gap-2 text-muted">
                      <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
                      {s.label}
                      <span className="ml-auto pl-3 text-ink tabular-nums">{format(s.value(row))}</span>
                    </p>
                  ))}
                  {series.length > 1 && (
                    <p className="mt-1 flex border-t border-line pt-1 font-medium">{total}<span className="ml-auto pl-3 tabular-nums">{format(sum(row))}</span></p>
                  )}
                </div>
              )}
            </div>
            <div aria-hidden className="mt-2 flex h-4 text-xs text-muted">
              {data.map((d, i) => (
                <div key={id(d)} className="relative min-w-0 flex-1">
                  {/* Counted from today back, so today always has its date. */}
                  {(data.length - 1 - i) % every === 0 && (
                    <span className={`absolute whitespace-nowrap ${i === data.length - 1 && data.length > 7 ? "right-0" : "left-1/2 -translate-x-1/2"}`}>{short(d)}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
