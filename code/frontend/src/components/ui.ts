// Shared Tailwind classes: clean and professional. White surfaces with hairline borders,
// one dark primary action, quiet secondary ones.
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender";

export const primaryButton =
  `inline-flex items-center justify-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-sm font-medium text-white ` +
  `shadow-sm transition hover:bg-ink/90 disabled:opacity-40 ${focus}`;

export const secondaryButton =
  `inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm ` +
  `font-medium text-ink shadow-sm transition hover:bg-field disabled:opacity-40 ${focus}`;

export const ghostButton =
  `inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm text-muted ` +
  `transition hover:bg-field hover:text-ink disabled:opacity-40 ${focus}`;

export const iconButton =
  `inline-flex size-9 items-center justify-center rounded-lg transition ` +
  `hover:bg-field disabled:opacity-40 ${focus}`;

export const input =
  "w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[0.95rem] shadow-sm placeholder:text-muted " +
  "transition focus:border-lavender-deep/50 focus:ring-4 focus:ring-lavender/25 focus:outline-none " +
  "disabled:bg-field disabled:text-muted";

export const chip =
  `rounded-full px-4 py-2 text-sm transition hover:-translate-y-0.5 ${focus}`;

export const card = "rounded-2xl border border-line bg-white shadow-[0_1px_3px_rgb(29_27_34/0.05)]";

/** Small labels; the tone says what kind of fact it is. */
const badgeBase = "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset";
export const badge = `${badgeBase} bg-teal-soft text-teal-deep ring-teal/20`; // fine, on
export const badgeQuiet = `${badgeBase} bg-field text-ink/70 ring-line`; // neutral: a kind, read only
export const badgeWarn = `${badgeBase} bg-ember-soft text-ember-deep ring-ember/30`; // needs attention
export const badgeDanger = `${badgeBase} bg-flame/10 text-flame ring-flame/30`; // broken: act now (e.g. an expired key)

/** Logging out: its own look (flame), so it is never mistaken for an ordinary button. */
export const logoutButton =
  `inline-flex items-center justify-center gap-2 rounded-xl border border-flame/30 bg-white px-4 py-2.5 text-sm ` +
  `font-medium text-flame transition hover:border-flame hover:bg-flame hover:text-white ${focus}`;

export const dangerButton =
  `inline-flex items-center justify-center rounded-xl bg-flame px-4 py-2 text-sm font-medium text-white ` +
  `shadow-sm transition hover:bg-flame/90 ${focus}`;
