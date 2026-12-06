import { useState } from "react";

import { useT } from "../i18n";
import type { Agent } from "../lib/api";
import { matches } from "../lib/search";
import { AgentAvatar } from "./AgentAvatar";
import { SearchInput } from "./SearchInput";
import { GroupTitle, Sheet } from "./Sheet";

/** Choose from many agents: search, and your own apart from those shared with you. */
export function AgentPicker({ agents, current, onChoose, onClose }: {
  agents: Agent[];
  current: number;
  onChoose: (agent: Agent) => void;
  onClose: () => void;
}) {
  const t = useT().talk;
  const [query, setQuery] = useState("");

  const found = agents.filter((a) => matches(query, a.name, a.role ?? "", a.shared_by ?? ""));
  const groups = [
    { title: t.mine, agents: found.filter((a) => a.mine) },
    { title: t.sharedWithMe, agents: found.filter((a) => !a.mine) },
  ].filter((g) => g.agents.length > 0);

  return (
    <Sheet title={t.choose} onClose={onClose}>
      <form
        className="px-5 pt-4 pb-2"
        onSubmit={(e) => {
          e.preventDefault(); // Enter: the first match
          if (found[0]) onChoose(found[0]);
        }}
      >
        <SearchInput value={query} onChange={setQuery} label={t.searchAgents} />
      </form>
      <div className="overflow-y-auto px-3">
        {groups.map((group) => (
          <section key={group.title} className="mt-3">
            <GroupTitle title={group.title} />
            <ul>
              {group.agents.map((a) => (
                <li key={a.id}>
                  <button
                    onClick={() => onChoose(a)}
                    aria-current={a.id === current}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-field aria-[current=true]:bg-lavender-soft"
                  >
                    <AgentAvatar agent={a} className="size-10 text-sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{a.name}</span>
                      <span className="block truncate text-sm text-muted">
                        {[a.role, a.shared_by && t.from.replace("{name}", a.shared_by)].filter(Boolean).join(" · ") || " "}
                      </span>
                    </span>
                    {a.id === current && (
                      <svg viewBox="0 0 24 24" aria-hidden className="size-5 shrink-0 fill-none stroke-lavender-deep stroke-2">
                        <path d="m5 12 4.5 4.5L19 7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {found.length === 0 && <p className="px-2 py-8 text-center text-muted">{t.noMatch}</p>}
      </div>
    </Sheet>
  );
}
