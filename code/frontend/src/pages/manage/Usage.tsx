import type { ReactNode } from "react";
import { useLoaderData, useNavigation, useSearchParams } from "react-router";

import { ColumnChart } from "../../components/ColumnChart";
import { card } from "../../components/ui";
import { useLanguage, useT } from "../../i18n";
import type { UsageDay, UsageTotals, UserUsage } from "../../lib/api";

export const PERIODS = [7, 30, 90];

// Checked for colour blindness side by side; one colour per thing, everywhere on this page.
const COLORS = { llm: "#257de0", summary: "#f47230", stt: "#00b894", tts: "#f2a600", call: "#6b63b5", chat: "#6b63b5" };

export function UsageError() {
  return <p role="alert" className="text-flame">{useT().usage.loadFailed}</p>;
}

const sumOf = (days: UsageDay[], value: (d: UsageDay) => number) => days.reduce((sum, d) => sum + value(d), 0);
const tokens = (d: UsageTotals, kind: "llm" | "summary") => d[kind].input_tokens + d[kind].output_tokens;

function useFormat() {
  const t = useT().usage;
  const language = useLanguage((s) => s.language);
  const number = (n: number, digits = 0) => n.toLocaleString(language, { maximumFractionDigits: digits });
  const compact = (n: number) => n.toLocaleString(language, { notation: "compact", maximumFractionDigits: 1 });
  const minutes = (seconds: number) => t.minutes.replace("{n}", number(seconds / 60, seconds < 600 ? 1 : 0));
  const date = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00`).toLocaleDateString(language, options);
  return { number, compact, minutes, date };
}

/** Admins: what the AI services used per day, how long was called and how much was chatted. */
export function Usage() {
  const t = useT().usage;
  const { days, users } = useLoaderData<{ days: UsageDay[]; users: UserUsage[] }>(); // loaded by the route
  const f = useFormat();
  const [, setSearch] = useSearchParams();
  const loading = useNavigation().state === "loading";

  const chart = {
    data: days, id: (d: UsageDay) => d.day, empty: t.empty, total: t.total,
    short: (d: UsageDay) => f.date(d.day, { day: "numeric", month: "short" }),
    long: (d: UsageDay) => f.date(d.day, { weekday: "long", day: "numeric", month: "long" }),
  };
  const totals = [
    { label: t.kinds.llm, color: COLORS.llm, value: t.tokensTotal.replace("{n}", f.compact(sumOf(days, (d) => tokens(d, "llm")))) },
    { label: t.kinds.summary, color: COLORS.summary, value: t.tokensTotal.replace("{n}", f.compact(sumOf(days, (d) => tokens(d, "summary")))) },
    { label: t.kinds.stt, color: COLORS.stt, value: f.minutes(sumOf(days, (d) => d.stt_seconds)) },
    { label: t.kinds.tts, color: COLORS.tts, value: t.characters.replace("{n}", f.compact(sumOf(days, (d) => d.tts_characters))) },
    { label: t.called, color: COLORS.call, value: f.minutes(sumOf(days, (d) => d.call_seconds)) },
    { label: t.messages, color: COLORS.chat, value: f.number(sumOf(days, (d) => d.messages)) },
  ];

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-muted">{t.intro}</p>
        <div role="group" aria-label={t.period} className="flex rounded-xl border border-line bg-white p-1 shadow-sm">
          {PERIODS.map((n) => (
            <button key={n} aria-pressed={days.length === n} onClick={() => setSearch({ days: String(n) }, { replace: true, preventScrollReset: true })}
              className="rounded-lg px-3 py-1.5 text-sm text-muted transition hover:text-ink focus-visible:outline-2 focus-visible:outline-lavender aria-pressed:bg-ink aria-pressed:font-medium aria-pressed:text-white">
              {t.lastDays.replace("{n}", String(n))}
            </button>
          ))}
        </div>
      </div>

      <div className={`flex flex-col gap-6 transition-opacity ${loading ? "opacity-60" : ""}`}>
        <section className={`${card} p-6`}>
          <h2 className="mb-4 text-sm text-muted">{t.inPeriod}</h2>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3">
            {totals.map((item) => (
              <div key={item.label}>
                <dt className="flex items-center gap-2 text-sm text-muted">
                  <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: item.color }} />
                  {item.label}
                </dt>
                <dd className="mt-1 text-xl font-semibold">{item.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <ColumnChart {...chart} title={t.tokensPerDay} format={f.compact}
          series={[
            { label: t.kinds.llm, color: COLORS.llm, value: (d) => tokens(d, "llm") },
            { label: t.kinds.summary, color: COLORS.summary, value: (d) => tokens(d, "summary") },
          ]} />
        <div className="grid gap-6 md:grid-cols-2">
          <ColumnChart {...chart} title={t.sttPerDay} format={(n) => t.minutes.replace("{n}", f.number(n, n < 10 ? 1 : 0))}
            series={[{ label: t.kinds.stt, color: COLORS.stt, value: (d) => d.stt_seconds / 60 }]} />
          <ColumnChart {...chart} title={t.ttsPerDay} format={f.compact} whole
            series={[{ label: t.kinds.tts, color: COLORS.tts, value: (d) => d.tts_characters }]} />
          <ColumnChart {...chart} title={t.callsPerDay} format={(n) => t.minutes.replace("{n}", f.number(n, n < 10 ? 1 : 0))}
            series={[{ label: t.called, color: COLORS.call, value: (d) => d.call_seconds / 60 }]} />
          <ColumnChart {...chart} title={t.chatsPerDay} format={(n) => f.number(n)} whole
            series={[{ label: t.messages, color: COLORS.chat, value: (d) => d.messages }]} />
        </div>

        <UserTable users={users} />
        <DayTable days={days} />
      </div>
    </>
  );
}

const used = (d: UsageTotals) => d.call_seconds || d.messages || d.stt_seconds || d.tts_characters || tokens(d, "llm") || tokens(d, "summary");

/** Who used how much in the period, most tokens first. */
function UserTable({ users }: { users: UserUsage[] }) {
  const t = useT().usage;
  if (users.length === 0) return null;
  const sorted = [...users].sort((a, b) => tokens(b, "llm") + tokens(b, "summary") - tokens(a, "llm") - tokens(a, "summary"));
  return (
    <Table title={t.perUser} first={t.user} rows={sorted.map((u) => ({
      key: String(u.user_id),
      totals: u,
      label: u.user_id === 0 ? <span className="font-normal text-muted">{t.unassigned}</span>
        : u.name === null ? <span className="font-normal text-muted">{t.deleted}</span>
          : <>{u.name}<span className="block text-xs font-normal text-muted">{u.email}</span></>,
    }))} />
  );
}

/** The same numbers as the charts, newest first. */
function DayTable({ days }: { days: UsageDay[] }) {
  const t = useT().usage;
  const f = useFormat();
  const rows = days.filter(used).reverse();
  if (rows.length === 0) return null;
  return (
    <Table title={t.perDay} first={t.day} rows={rows.map((d) => ({
      key: d.day, totals: d, label: f.date(d.day, { weekday: "short", day: "numeric", month: "short" }),
    }))} />
  );
}

/** Totals in a row each, with input and output tokens apart. Wide screens: a table; narrow ones:
 * a block per row. Never a table that scrolls on its own. */
function Table({ title, first, rows }: { title: string; first: string; rows: { key: string; label: ReactNode; totals: UsageTotals }[] }) {
  const t = useT().usage;
  const f = useFormat();
  const head = "px-2 py-3 text-right font-medium first:pl-6 last:pr-6 align-bottom";
  const cell = "px-2 py-3 text-right first:pl-6 last:pr-6";
  const dash = <span className="text-muted">–</span>;
  const llm = (d: UsageTotals, kind: "llm" | "summary") => tokens(d, kind) ? (
    <>{f.number(tokens(d, kind))}<span className="block text-xs text-muted">{t.inOut.replace("{in}", f.compact(d[kind].input_tokens)).replace("{out}", f.compact(d[kind].output_tokens))}</span></>
  ) : dash;
  return (
    <section className={`${card} overflow-hidden`}>
      <h2 className="px-6 pt-5 pb-2 font-semibold">{title}</h2>
      <ul className="lg:hidden">
        {rows.map(({ key, label, totals: d }) => (
          <li key={key} className="border-t border-line px-6 py-4">
            <p className="mb-2 font-medium break-words">{label}</p>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm tabular-nums sm:grid-cols-3">
              {[
                [t.kinds.llm, llm(d, "llm")],
                [t.kinds.summary, llm(d, "summary")],
                [t.kinds.stt, d.stt_seconds ? f.minutes(d.stt_seconds) : dash],
                [t.kinds.tts, d.tts_characters ? t.characters.replace("{n}", f.number(d.tts_characters)) : dash],
                [t.called, d.call_seconds ? f.minutes(d.call_seconds) : dash],
                [t.messages, d.messages ? f.number(d.messages) : dash],
              ].map(([name, value], i) => (
                <div key={i}>
                  <dt className="text-xs text-muted">{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <div className="hidden lg:block">
        <table className="w-full table-fixed text-sm tabular-nums">
          <thead className="text-xs text-muted">
            <tr className="border-b border-line">
              <th scope="col" className={`${head} w-[22%] text-left!`}>{first}</th>
              <th scope="col" className={head}>{t.kinds.llm}<span className="block font-normal">{t.tokens}</span></th>
              <th scope="col" className={head}>{t.kinds.summary}<span className="block font-normal">{t.tokens}</span></th>
              <th scope="col" className={head}>{t.kinds.stt}</th>
              <th scope="col" className={head}>{t.kinds.tts}</th>
              <th scope="col" className={head}>{t.called}</th>
              <th scope="col" className={head}>{t.messages}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, label, totals: d }) => (
              <tr key={key} className="border-b border-line last:border-b-0">
                <th scope="row" className={`${cell} text-left! font-medium break-words`}>{label}</th>
                <td className={cell}>{llm(d, "llm")}</td>
                <td className={cell}>{llm(d, "summary")}</td>
                <td className={cell}>{d.stt_seconds ? f.minutes(d.stt_seconds) : dash}</td>
                <td className={cell}>{d.tts_characters ? t.characters.replace("{n}", f.number(d.tts_characters)) : dash}</td>
                <td className={cell}>{d.call_seconds ? f.minutes(d.call_seconds) : dash}</td>
                <td className={cell}>{d.messages ? f.number(d.messages) : dash}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
