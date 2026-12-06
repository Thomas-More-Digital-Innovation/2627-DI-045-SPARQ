import type { ReactNode } from "react";

/** A labelled form control. group: several controls (a div, not a <label>, which would pass
 * clicks to its first button). */
export function Field({ label, hint, group, children }: { label: string; hint?: ReactNode; group?: boolean; children: ReactNode }) {
  const Tag = group ? "div" : "label";
  return (
    <Tag className="flex min-w-0 flex-col gap-2" role={group ? "group" : undefined} aria-label={group ? label : undefined}>
      <span className="px-1 text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="px-1 text-sm text-muted">{hint}</span>}
    </Tag>
  );
}
