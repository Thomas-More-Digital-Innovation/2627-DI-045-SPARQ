import { useEffect, useRef, useState } from "react";

import { useT } from "../i18n";
import type { Agent } from "../lib/api";
import { matches } from "../lib/search";
import { AgentAvatar } from "./AgentAvatar";
import { SearchInput } from "./SearchInput";
import { iconButton } from "./ui";

/** Choose from many agents: search, and your own apart from those shared with you.
 * A sheet from the bottom on phones, a dialog in the middle on larger screens. */
export function AgentPicker({ agents, current, onChoose, onClose }: {
  agents: Agent[];
  current: number;
  onChoose: (agent: Agent) => void;
  onClose: () => void;
}) {
  const t = useT().talk;
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLFormElement>(null);
  const [query, setQuery] = useState("");

  // A modal <dialog>: focus stays inside, Escape closes it. Typing goes to the search field.
  useEffect(() => {
    dialog.current?.showModal();
    search.current?.querySelector("input")?.focus();
  }, []);

  const found = agents.filter((a) => matches(query, a.name, a.role ?? "", a.shared_by ?? ""));
  const groups = [
    { title: t.mine, agents: found.filter((a) => a.mine) },
    { title: t.sharedWithMe, agents: found.filter((a) => !a.mine) },
  ].filter((g) => g.agents.length > 0);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()} // a click outside
      aria-label={t.choose}
      className="m-0 mt-auto max-h-[85dvh] text-left w-full max-w-none rounded-t-2xl border border-line bg-white p-0 shadow-xl backdrop:bg-ink/30 backdrop:backdrop-blur-sm sm:m-auto sm:max-h-[70vh] sm:max-w-lg sm:rounded-2xl"
    >
      <div className="flex max-h-[inherit] flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 pt-4 pb-3">
          <h2 className="font-semibold">{t.choose}</h2>
          <button className={`${iconButton} text-muted hover:text-ink`} onClick={() => dialog.current?.close()}
            aria-label={t.close}>
            <svg viewBox="0 0 24 24" aria-hidden className="size-5 fill-none stroke-current stroke-2">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <form
          ref={search}
          className="px-5 pt-4 pb-2"
          onSubmit={(e) => {
            e.preventDefault(); // Enter: the first match
            if (found[0]) onChoose(found[0]);
          }}
        >
          <SearchInput value={query} onChange={setQuery} label={t.searchAgents} />
        </form>
        <div className="overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {groups.map((group) => (
            <section key={group.title} className="mt-3">
              <h3 className="px-2 pb-1 text-xs font-medium tracking-wide text-muted uppercase">{group.title}</h3>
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
      </div>
    </dialog>
  );
}
