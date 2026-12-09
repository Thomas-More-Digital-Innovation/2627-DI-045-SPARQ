import { Field } from "./Field";
import { badgeDanger, badgeQuiet, badgeWarn, input } from "./ui";
import { useLanguage, useT } from "../i18n";

/** From this many days before, an expiry is a warning (and shows on home: backend app/expiry.py). */
export const WARN_DAYS = 7;

/** Days from today (local) until a YYYY-MM-DD date: 0 today, negative once past. */
export function daysLeft(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.UTC(y, m - 1, d) - start) / 86_400_000);
}

/** "Expires in 3 days", "Expired", ...: the text for a date, in the app's language. */
export function useExpiryText() {
  const t = useT().expiry;
  const language = useLanguage((s) => s.language);
  return (date: string) => {
    const days = daysLeft(date);
    if (days < 0) return t.expired;
    if (days === 0) return t.today;
    if (days === 1) return t.tomorrow;
    if (days <= WARN_DAYS) return t.inDays.replace("{count}", String(days));
    const [y, m, d] = date.split("-").map(Number);
    return t.on.replace("{date}", new Date(y, m - 1, d).toLocaleDateString(language, { day: "numeric", month: "short", year: "numeric" }));
  };
}

/** A badge for a key or token with an expiry date: red once expired, amber within a week, else quiet. */
export function ExpiryBadge({ date }: { date: string | null | undefined }) {
  const text = useExpiryText();
  if (!date) return null;
  const days = daysLeft(date);
  return <span className={days < 0 ? badgeDanger : days <= WARN_DAYS ? badgeWarn : badgeQuiet}>{text(date)}</span>;
}

/** The optional date a key or token stops working. Empty: no date (the form sends null). */
export function ExpiryField({ name = "expires_on", initial, hint }: { name?: string; initial?: string | null; hint?: string }) {
  const t = useT().expiry;
  return (
    <Field label={t.label} hint={hint ?? t.hint}>
      <input className={input} name={name} type="date" defaultValue={initial ?? ""} />
    </Field>
  );
}
