import type { SelectHTMLAttributes } from "react";

import { LANGUAGES, type Language } from "../i18n";

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & {
  onChange?: (language: Language) => void;
};

/** Dropdown with every language Sparq knows, each in its own name. */
export function LanguageSelect({ onChange, className = "", ...props }: Props) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <select
        {...props}
        onChange={(e) => onChange?.(e.target.value as Language)}
        className="w-full cursor-pointer appearance-none rounded-xl border border-line bg-white py-2 pr-9 pl-3.5 text-sm shadow-sm transition hover:bg-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender disabled:opacity-40"
      >
        {(Object.keys(LANGUAGES) as Language[]).map((code) => (
          <option key={code} value={code} lang={code}>
            {LANGUAGES[code]}
          </option>
        ))}
      </select>
      <svg viewBox="0 0 24 24" aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 fill-none stroke-current stroke-2 text-muted">
        <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
