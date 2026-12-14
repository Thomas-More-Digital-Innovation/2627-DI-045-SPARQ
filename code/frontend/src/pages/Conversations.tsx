import { useState } from "react";
import { useLoaderData, useRevalidator } from "react-router";

import { AgentAvatar } from "../components/AgentAvatar";
import { Markdown } from "../components/Markdown";
import { PageTitle } from "../components/PageTitle";
import { SearchInput } from "../components/SearchInput";
import { card, dangerButton, ghostButton } from "../components/ui";
import { useLanguage, useT } from "../i18n";
import { deleteConversation, type Agent, type Conversation } from "../lib/api";
import { matches } from "../lib/search";

export function ConversationsError() {
  return <p role="alert" className="text-flame">{useT().conversations.loadFailed}</p>;
}

/** Your past conversations: only their summaries, what was said is never stored. */
export function Conversations() {
  const t = useT().conversations;
  const { conversations, agents } = useLoaderData<{ conversations: Conversation[]; agents: Agent[] }>();
  const [query, setQuery] = useState("");
  const shown = conversations.filter((c) => matches(query, c.agent_name, c.summary ?? ""));

  return (
    <section className="mx-auto w-full max-w-4xl px-5 pt-8 pb-20 sm:pt-12">
      <PageTitle title={t.title} intro={t.intro} />
      {conversations.length > 0 && (
        <div className="mb-6">
          <SearchInput value={query} onChange={setQuery} label={t.search} />
        </div>
      )}
      <ul className="grid gap-4">
        {shown.map((c) => (
          <Item key={c.id} conversation={c} agent={agents.find((a) => a.id === c.agent_id)} />
        ))}
        {shown.length === 0 && (
          <li className={`${card} px-6 py-10 text-center text-muted`}>{conversations.length ? t.noResults : t.empty}</li>
        )}
      </ul>
    </section>
  );
}

function Item({ conversation: c, agent }: { conversation: Conversation; agent?: Agent }) {
  const t = useT().conversations;
  const language = useLanguage((s) => s.language);
  const { revalidate } = useRevalidator();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(false);

  const start = new Date(c.started_at);
  const minutes = Math.max(1, Math.round((new Date(c.ended_at).getTime() - start.getTime()) / 60000));
  const when = start.toLocaleString(language, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

  async function remove() {
    setError(false);
    try {
      await deleteConversation(c.id);
      await revalidate();
    } catch {
      setError(true);
    }
  }

  return (
    <li className={`${card} flex flex-col gap-3 px-6 py-5`}>
      <div className="flex flex-wrap items-center gap-3">
        {/* The agent's photo while you may still use it; else its initial. */}
        <AgentAvatar agent={agent ?? { id: c.agent_id ?? 0, name: c.agent_name, photo_url: null }} className="size-10" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{c.agent_name}</p>
          <p className="text-sm text-muted">
            {when} · {t.minutes.replace("{count}", String(minutes))}
          </p>
        </div>
        {confirming ? (
          <div className="flex items-center gap-2" role="alertdialog" aria-label={t.delete}>
            <span className="text-sm">{t.confirmDelete}</span>
            <button className={dangerButton}
              onClick={remove}>
              {t.yes}
            </button>
            <button className={ghostButton} onClick={() => setConfirming(false)}>{t.no}</button>
          </div>
        ) : (
          <button className={ghostButton} onClick={() => setConfirming(true)}>{t.delete}</button>
        )}
      </div>
      {c.summary ? <Markdown>{c.summary}</Markdown> : <p className="text-muted italic">{t.noSummary}</p>}
      {error && <p role="alert" className="text-sm text-flame">{t.failed}</p>}
    </li>
  );
}
