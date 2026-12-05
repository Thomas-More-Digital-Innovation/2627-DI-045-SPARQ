import { useEffect, useState, type FormEvent } from "react";
import { useLoaderData, useRevalidator } from "react-router";

import { AgentAvatar } from "../components/AgentAvatar";
import { SearchInput } from "../components/SearchInput";
import { ghostButton, input, primaryButton } from "../components/ui";
import { useT } from "../i18n";
import {
  ApiError, changeAgent, createAgent, deleteAgent, listUsers, shareAgent, type Agent, type ManagedUser,
} from "../lib/api";
import { toPhoto } from "../lib/photo";
import { matches } from "../lib/search";
import { useAuth } from "../stores/auth";

const card = "rounded-[2rem] bg-white shadow-[0_20px_60px_-20px_rgb(29_27_34/0.15)]";

export function AgentsError() {
  return <p role="alert" className="text-flame">{useT().agents.loadFailed}</p>;
}

/** Agents: your own (private unless you are an admin and share them) and those shared with you. */
export function Agents() {
  const t = useT().agents;
  const all = useLoaderData<Agent[]>(); // own first, then those shared with you (from the backend)
  const [editing, setEditing] = useState<Agent | "new" | null>(null);
  const [query, setQuery] = useState("");
  const agents = all.filter((a) => matches(query, a.name, a.system_prompt));

  return (
    <section className="mx-auto w-full max-w-4xl px-5 pt-12 pb-20">
      <h1 className="text-3xl font-semibold tracking-tight">{t.title}</h1>
      <p className="mt-2 mb-6 text-muted">{t.intro}</p>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <SearchInput value={query} onChange={setQuery} label={t.search} />
        {editing === null && (
          <button className={primaryButton} onClick={() => setEditing("new")}>
            + {t.new}
          </button>
        )}
      </div>

      {editing === "new" && <AgentForm onDone={() => setEditing(null)} />}

      <ul className="grid gap-4">
        {agents.map((agent) =>
          editing !== "new" && editing?.id === agent.id ? (
            <li key={agent.id}>
              <AgentForm agent={agent} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <AgentCard key={agent.id} agent={agent} onEdit={() => setEditing(agent)} />
          ),
        )}
        {agents.length === 0 && editing === null && (
          <li className={`${card} px-6 py-10 text-center text-muted`}>{all.length ? t.noResults : t.empty}</li>
        )}
      </ul>
    </section>
  );
}

function AgentCard({ agent, onEdit }: { agent: Agent; onEdit: () => void }) {
  const t = useT().agents;
  const { revalidate } = useRevalidator();
  const [confirming, setConfirming] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState(false);
  const sharedWith = agent.shared_with?.length ?? 0;

  async function act(action: () => Promise<unknown>) {
    setError(false);
    try {
      await action();
      await revalidate();
    } catch {
      setError(true);
    }
  }

  return (
    <li className={`${card} flex flex-wrap items-center gap-4 px-6 py-5`}>
      <AgentAvatar agent={agent} className="size-14 text-xl" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {agent.name}
          {sharedWith > 0 && (
            <span className={badge}>{t.sharedWith.replace("{count}", String(sharedWith))}</span>
          )}
          {agent.shared_by && <span className={badge}>{t.sharedBy.replace("{name}", agent.shared_by)}</span>}
        </p>
        {agent.role && <p className="text-sm text-ink/80">{agent.role}</p>}
        <p className="line-clamp-2 text-sm text-muted">{agent.system_prompt ?? t.sharedWithYou}</p>
      </div>
      {confirming ? (
        <div className="flex items-center gap-2" role="alertdialog" aria-label={t.delete}>
          <span className="text-sm">{t.confirmDelete.replace("{name}", agent.name)}</span>
          <button className="rounded-full bg-flame px-4 py-2 text-sm font-medium text-white transition hover:bg-flame/85"
            onClick={() => act(() => deleteAgent(agent.id))}>
            {t.yes}
          </button>
          <button className={ghostButton} onClick={() => setConfirming(false)}>
            {t.no}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          {agent.can_share && !sharing && (
            <button className={`${ghostButton} text-ink ring-1 ring-line`} onClick={() => setSharing(true)}>
              {t.share}
            </button>
          )}
          {agent.mine && (
            <>
              <button className={ghostButton} onClick={onEdit}>{t.edit}</button>
              <button className={ghostButton} onClick={() => setConfirming(true)}>{t.delete}</button>
            </>
          )}
        </div>
      )}
      {sharing && <SharePanel agent={agent} onDone={() => setSharing(false)} />}
      {error && <p role="alert" className="w-full text-sm text-flame">{t.failed}</p>}
    </li>
  );
}

const badge = "rounded-full bg-teal-soft px-2.5 py-0.5 text-xs font-normal";

/** Admins: tick who may talk to this agent. Nobody ticked = private again. */
function SharePanel({ agent, onDone }: { agent: Agent; onDone: () => void }) {
  const t = useT().agents;
  const me = useAuth((s) => s.user?.email);
  const { revalidate } = useRevalidator();
  const [users, setUsers] = useState<ManagedUser[] | null>(null);
  const [chosen, setChosen] = useState(new Set(agent.shared_with ?? []));
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    listUsers().then((all) => setUsers(all.filter((u) => u.email !== me)), () => setError(true));
  }, [me]);

  const shown = (users ?? []).filter((u) => matches(query, `${u.first_name} ${u.last_name}`, u.email));
  const everyone = users !== null && users.length > 0 && users.every((u) => chosen.has(u.id));

  function toggle(ids: number[], on: boolean) {
    const next = new Set(chosen);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    setChosen(next);
  }

  async function save() {
    setBusy(true);
    setError(false);
    try {
      await shareAgent(agent.id, [...chosen]);
      await revalidate();
      onDone();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-3 border-t border-line pt-4">
      <p className="text-sm font-medium">{t.shareTitle.replace("{name}", agent.name)}</p>
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput value={query} onChange={setQuery} label={t.searchUsers} />
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-ink" checked={everyone}
            onChange={(e) => toggle((users ?? []).map((u) => u.id), e.target.checked)} />
          {t.everyone}
        </label>
      </div>
      <ul className="max-h-64 overflow-y-auto rounded-2xl bg-field p-1">
        {users === null && !error && <li className="px-3 py-2 text-sm text-muted">…</li>}
        {shown.map((u) => (
          <li key={u.id}>
            <label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm hover:bg-white">
              <input type="checkbox" className="size-4 accent-ink" checked={chosen.has(u.id)}
                onChange={(e) => toggle([u.id], e.target.checked)} />
              <span className="font-medium">{u.first_name} {u.last_name}</span>
              <span className="truncate text-muted">{u.email}</span>
            </label>
          </li>
        ))}
        {users !== null && shown.length === 0 && <li className="px-3 py-2 text-sm text-muted">{t.noUsers}</li>}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <button className={primaryButton} disabled={busy || users === null} onClick={save}>
          {busy ? t.saving : t.saveSharing.replace("{count}", String(chosen.size))}
        </button>
        <button className={ghostButton} onClick={onDone}>{t.cancel}</button>
        {error && <p role="alert" className="text-sm text-flame">{t.failed}</p>}
      </div>
    </div>
  );
}

function AgentForm({ agent, onDone }: { agent?: Agent; onDone: () => void }) {
  const t = useT().agents;
  const { revalidate } = useRevalidator();
  // undefined: keep the current photo; "": remove it; a data URL: the new photo.
  const [photo, setPhoto] = useState<string | undefined>(undefined);
  const [name, setName] = useState(agent?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shownPhoto = photo === undefined ? (agent?.photo_url ?? null) : photo || null;

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      setPhoto(await toPhoto(file));
    } catch {
      setError(t.badPhoto);
    }
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const changes = {
      name,
      role: String(form.get("role")),
      system_prompt: String(form.get("system_prompt")),
      photo,
    };
    setBusy(true);
    setError(null);
    try {
      await (agent ? changeAgent(agent.id, changes) : createAgent(changes));
      await revalidate();
      onDone();
    } catch (err) {
      setError(err instanceof ApiError && [413, 422].includes(err.status) ? t.invalid : t.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className={`${card} flex flex-col gap-5 p-6`}>
      <h2 className="text-lg font-semibold">{agent ? t.editTitle : t.new}</h2>

      <div className="flex items-center gap-4">
        <label className="group relative cursor-pointer rounded-full focus-within:ring-2 focus-within:ring-lavender" title={t.photo}>
          <AgentAvatar agent={{ id: agent?.id ?? 0, name: name || "?", photo_url: shownPhoto }} className="size-20 text-2xl" />
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-ink/40 text-xs font-medium text-white opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
            {t.photo}
          </span>
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
            onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        <div className="flex flex-col items-start gap-1">
          <span className="text-sm text-muted">{t.photoHint}</span>
          {shownPhoto && (
            <button type="button" className={`${ghostButton} -ml-4 py-1.5`} onClick={() => setPhoto("")}>
              {t.removePhoto}
            </button>
          )}
        </div>
      </div>

      <label className="flex flex-col gap-2">
        <span className="px-1 text-sm font-medium">{t.name}</span>
        <input className={input} value={name} onChange={(e) => setName(e.target.value)}
          placeholder={t.namePlaceholder} maxLength={60} required />
      </label>

      <label className="flex flex-col gap-2">
        <span className="px-1 text-sm font-medium">{t.role}</span>
        <input className={input} name="role" defaultValue={agent?.role ?? ""}
          placeholder={t.rolePlaceholder} maxLength={80} />
      </label>

      <label className="flex flex-col gap-2">
        <span className="px-1 text-sm font-medium">{t.prompt}</span>
        <textarea className={`${input} min-h-40 resize-y leading-relaxed`} name="system_prompt"
          defaultValue={agent?.system_prompt ?? ""} placeholder={t.promptPlaceholder} maxLength={4000} required />
        <span className="px-1 text-sm text-muted">{t.promptHint}</span>
      </label>

      {error && <p role="alert" className="text-sm text-flame">{error}</p>}

      <div className="flex gap-2">
        <button className={primaryButton} disabled={busy}>{busy ? t.saving : t.save}</button>
        <button type="button" className={ghostButton} onClick={onDone}>{t.cancel}</button>
      </div>
    </form>
  );
}
