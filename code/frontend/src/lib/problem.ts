import type { useT } from "../i18n";

type Texts = ReturnType<typeof useT>["talk"]["problems"];

const REASONS = ["daily", "busy", "credit", "key", "access", "settings", "offline", "down", "refused", "silent"] as const;

/** An AI service that fails during the conversation, as the backend reports it (app/problems.py). */
export interface Problem {
  type: "problem";
  kind: string | null; // llm, stt or tts
  service: string | null;
  model: string | null;
  reason: string;
  wait: number | null; // seconds
}

export function isProblem(data: unknown): data is Problem {
  return typeof data === "object" && data !== null && (data as Problem).type === "problem";
}

/** "The daily limit of Groq (language model, gpt-oss-20b) is used up. Works again in about 15 min." */
export function problemText(t: Texts, p: Problem): string {
  if (!p.kind || !p.service) return t.other;
  const reason = REASONS.find((r) => r === p.reason) ?? "unknown";
  const details = [t.services[p.kind], p.model].filter(Boolean).join(", ");
  const parts = [t[reason].replace("{service}", `${p.service} (${details})`)];
  if (p.wait && (reason === "daily" || reason === "busy")) parts.push(t.retry.replace("{time}", duration(t, p.wait)));
  if (p.kind === "llm" && (reason === "daily" || reason === "credit")) parts.push(t.switch);
  return parts.join(" ");
}

function duration(t: Texts, seconds: number): string {
  if (seconds < 60) return t.seconds.replace("{n}", String(seconds));
  if (seconds < 3600) return t.minutes.replace("{n}", String(Math.ceil(seconds / 60)));
  return t.hours.replace("{n}", String(Math.ceil(seconds / 3600)));
}
