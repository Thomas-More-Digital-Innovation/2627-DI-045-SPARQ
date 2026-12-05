import type { Agent } from "../lib/api";

// Agents without a photo get a soft brand colour, always the same one per agent.
const TINTS = ["bg-ember-soft", "bg-teal-soft", "bg-lavender-soft"];

/** Round photo of an agent, or its first letter. Size via className (e.g. size-10). */
export function AgentAvatar({ agent, className = "" }: { agent: Pick<Agent, "id" | "name" | "photo_url">; className?: string }) {
  if (agent.photo_url) {
    return <img src={agent.photo_url} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />;
  }
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full font-medium ${TINTS[agent.id % TINTS.length]} ${className}`}
    >
      {agent.name[0]?.toUpperCase()}
    </span>
  );
}
