// Shared Tailwind classes: soft, round, quiet.
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender";

export const primaryButton =
  `inline-flex items-center justify-center gap-2 rounded-full bg-ink px-6 py-3 text-[0.95rem] ` +
  `font-medium text-white transition hover:bg-ink/85 disabled:opacity-40 ${focus}`;

export const ghostButton =
  `inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm text-muted ` +
  `transition hover:bg-field hover:text-ink disabled:opacity-40 ${focus}`;

export const iconButton =
  `inline-flex size-11 items-center justify-center rounded-full transition ` +
  `hover:bg-field disabled:opacity-40 ${focus}`;

export const input =
  "w-full rounded-2xl bg-field px-4 py-3.5 text-base placeholder:text-muted transition " +
  "focus:bg-white focus:ring-2 focus:ring-lavender focus:outline-none";

export const chip =
  `rounded-full px-4 py-2 text-sm transition hover:-translate-y-0.5 ${focus}`;
