import type { ComponentType } from "react";

/** A small square with a line icon, in a soft tint: tells kinds of things apart in lists. */
export type Tone = "lavender" | "teal" | "ember" | "flame";

const TONES: Record<Tone, string> = {
  lavender: "bg-lavender-soft text-lavender-deep ring-lavender/30",
  teal: "bg-teal-soft text-teal-deep ring-teal/20",
  ember: "bg-ember-soft text-ember-deep ring-ember/30",
  flame: "bg-flame/8 text-flame ring-flame/20",
};

export function IconTile({ icon: Icon, tone, className = "" }: {
  icon: ComponentType<{ className?: string }>;
  tone: Tone;
  className?: string;
}) {
  return (
    <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${TONES[tone]} ${className}`}>
      <Icon className="size-[1.125rem]" />
    </span>
  );
}
