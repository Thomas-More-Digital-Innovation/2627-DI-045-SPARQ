import { input } from "./ui";

/** Search field with a magnifier; the label doubles as placeholder. */
export function SearchInput({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <span className="relative block min-w-60 flex-1">
      <svg viewBox="0 0 24 24" aria-hidden
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 fill-none stroke-current stroke-[1.8] text-muted">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" strokeLinecap="round" />
      </svg>
      <input className={`${input} pl-11`} type="search" value={value} onChange={(e) => onChange(e.target.value)}
        placeholder={label} aria-label={label} />
    </span>
  );
}
