/**
 * The Sparq mark, alive: four ribbons around a sparkle.
 * Resting it is soft pastel; lit it takes full colour. The bottom ribbons follow
 * the user's voice, the top ribbons Sparq's, and the sparkle turns while it thinks.
 */

interface Props {
  lit?: boolean;
  userLevel?: number; // 0..1
  botLevel?: number; // 0..1
  thinking?: boolean;
  className?: string;
}

const RIBBONS = [
  { d: "M100 186 Q72 128 14 100", color: "var(--color-teal)", voice: "user" },
  { d: "M186 100 Q128 128 100 186", color: "var(--color-lavender)", voice: "user" },
  { d: "M14 100 Q72 72 100 14", color: "var(--color-ember)", voice: "bot" },
  { d: "M100 14 Q128 72 186 100", color: "var(--color-flame)", voice: "bot" },
] as const;

const WIDTH = 28;

export function SparqMark({ lit = false, userLevel = 0, botLevel = 0, thinking = false, className }: Props) {
  const width = (voice: "user" | "bot") =>
    WIDTH + Math.min(1, (voice === "user" ? userLevel : botLevel) * 3) * 12;

  return (
    <svg viewBox="-12 -12 224 224" className={className} aria-hidden>
      {RIBBONS.map((r) => (
        <path
          key={r.d}
          d={r.d}
          fill="none"
          stroke={r.color}
          strokeLinecap="round"
          style={{ strokeWidth: width(r.voice) }}
          className={`transition-[opacity,stroke-width] duration-200 ${lit ? "opacity-100" : "opacity-45"}`}
        />
      ))}
      <path
        d="M100 76 Q103 97 124 100 Q103 103 100 124 Q97 103 76 100 Q97 97 100 76Z"
        className={`origin-center fill-flame [transform-box:fill-box] ${
          thinking ? "motion-safe:animate-spin-slow" : ""
        }`}
      />
    </svg>
  );
}
