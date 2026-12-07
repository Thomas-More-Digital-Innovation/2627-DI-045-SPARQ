import { useEffect, useState, type SubmitEvent, type ReactNode } from "react";
import { Link, useLoaderData, useNavigate, useRevalidator } from "react-router";

import { AgentAvatar } from "../components/AgentAvatar";
import { AppIcon } from "../components/AppIcon";
import { MicIcon, PencilIcon, TrashIcon, UsersIcon } from "../components/icons";
import { LanguageSelect } from "../components/LanguageSelect";
import { PageTitle } from "../components/PageTitle";
import { SearchInput } from "../components/SearchInput";
import { badge, badgeQuiet, badgeWarn, card, dangerButton, ghostButton, iconButton, input, primaryButton } from "../components/ui";
import { LANGUAGES, useLanguage, useT, type Language } from "../i18n";
import {
  ApiError, CONNECTOR_KINDS, changeAgent, createAgent, deleteAgent, listUsers, shareAgent,
  type Agent, type AgentConnectors, type ConnectorKind, type ConnectorName, type ManagedUser, type MyApp,
} from "../lib/api";
import { toPhoto } from "../lib/photo";
import { matches } from "../lib/search";
import { useAgentChoice } from "../stores/agent";
import { useAuth } from "../stores/auth";

export function AgentsError() {
  return <p role="alert" className="text-flame">{useT().agents.loadFailed}</p>;
}

const SEARCH_AGENTS_FROM = 5;

/** Agents: your own (private unless you are an admin and share them) and those shared with you. */
export function Agents() {
  const t = useT().agents;
  // Agents: own first, then those shared with you. Connectors: what an agent can use.
  const { agents: all, connectors, apps } = useLoaderData<{ agents: Agent[]; connectors: ConnectorName[]; apps: MyApp[] }>();
  const [editing, setEditing] = useState<Agent | "new" | null>(null);
  const [query, setQuery] = useState("");
  const agents = all.filter((a) => matches(query, a.name, a.system_prompt));

  return (
    <section className="mx-auto w-full max-w-4xl px-5 pt-8 pb-20 sm:pt-12">
      <PageTitle title={t.title} intro={t.intro} />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        {/* Searching only helps once there are more than a few, as on the talk page. */}
        {all.length >= SEARCH_AGENTS_FROM && <SearchInput value={query} onChange={setQuery} label={t.search} />}
        {editing === null && (
          <button className={primaryButton} onClick={() => setEditing("new")}>
            + {t.new}
          </button>
        )}
      </div>

      {editing === "new" && <AgentForm connectors={connectors} apps={apps} onDone={() => setEditing(null)} />}

      {/* Your own and those shared with you apart: easier to find one among many. */}
      {[
        { title: t.mineTitle, list: agents.filter((a) => a.mine) },
        { title: t.sharedTitle, list: agents.filter((a) => !a.mine) },
      ].filter((g) => g.list.length > 0).map((group, _, groups) => (
        <section key={group.title} className="mb-8">
          {groups.length > 1 && (
            <h2 className="mb-3 text-xs font-medium tracking-wide text-muted uppercase">
              {group.title} · {group.list.length}
            </h2>
          )}
          <ul className="grid gap-3">
            {group.list.map((agent) =>
              editing !== "new" && editing?.id === agent.id ? (
                <li key={agent.id}>
                  <AgentForm agent={agent} connectors={connectors} apps={apps} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <AgentCard key={agent.id} agent={agent} apps={apps} onEdit={() => setEditing(agent)} />
              ),
            )}
          </ul>
        </section>
      ))}
      {agents.length === 0 && editing === null && (
        <p className={`${card} px-6 py-10 text-center text-muted`}>{all.length ? t.noResults : t.empty}</p>
      )}
    </section>
  );
}

function AgentCard({ agent, apps, onEdit }: { agent: Agent; apps: MyApp[]; onEdit: () => void }) {
  const t = useT().agents;
  const { revalidate } = useRevalidator();
  const [confirming, setConfirming] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState(false);
  const sharedWith = agent.shared_with?.length ?? 0;
  const choose = useAgentChoice((s) => s.choose);
  const navigate = useNavigate();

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
    <li className={`${card} flex flex-wrap items-center gap-x-3 gap-y-3 px-4 py-3 sm:gap-x-4 sm:px-5 sm:py-4`}>
      <AgentAvatar agent={agent} className="size-11 text-base sm:size-12 sm:text-lg" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
          <span className="truncate">{agent.name}</span>
          {sharedWith > 0 && (
            <span className={badge}>{t.sharedWith.replace("{count}", String(sharedWith))}</span>
          )}
          {agent.shared_by && <span className={badge}>{t.sharedBy.replace("{name}", agent.shared_by)}</span>}
        </p>
        <p className="truncate text-sm text-ink/80">
          {agent.role}
          {/* The language only where there is room. */}
          <span className="hidden sm:inline">{agent.role && " · "}{LANGUAGES[agent.language]}</span>
        </p>
        <p className="hidden text-sm text-muted sm:line-clamp-1">{agent.system_prompt ?? t.sharedWithYou}</p>
        {agent.apps.length > 0 && (
          <p className="mt-2 flex flex-wrap gap-1.5">
            {apps.filter((a) => agent.apps.includes(a.id)).map((a) => (
              <Link key={a.id} to="/settings" title={a.connected ? undefined : t.connectApp}
                className={a.connected ? badgeQuiet : badgeWarn}>
                {a.name}{!a.connected && ` · ${t.notConnected}`}
              </Link>
            ))}
          </p>
        )}
      </div>
      {confirming ? (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto" role="alertdialog" aria-label={t.delete}>
          <span className="text-sm">{t.confirmDelete.replace("{name}", agent.name)}</span>
          <button className={dangerButton}
            onClick={() => act(() => deleteAgent(agent.id))}>
            {t.yes}
          </button>
          <button className={ghostButton} onClick={() => setConfirming(false)}>
            {t.no}
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-0.5">
          {/* Phones: icons only, so each agent stays one line. */}
          <button className={`${primaryButton} mr-1 px-3 sm:px-4`} onClick={() => { choose(agent.id); navigate("/"); }}
            aria-label={`${t.talk}: ${agent.name}`}>
            <MicIcon className="size-4" />
            <span className="hidden sm:inline">{t.talk}</span>
          </button>
          {agent.can_share && !sharing && (
            <button className={`${iconButton} text-muted hover:text-ink`} onClick={() => setSharing(true)} title={t.share}
              aria-label={`${t.share}: ${agent.name}`}>
              <UsersIcon />
            </button>
          )}
          {agent.mine && (
            <span className="flex text-muted">
              <button className={`${iconButton} hover:text-ink`} onClick={onEdit} title={t.edit} aria-label={`${t.edit}: ${agent.name}`}>
                <PencilIcon />
              </button>
              <button className={`${iconButton} hover:text-flame`} onClick={() => setConfirming(true)} title={t.delete}
                aria-label={`${t.delete}: ${agent.name}`}>
                <TrashIcon />
              </button>
            </span>
          )}
        </div>
      )}
      {sharing && <SharePanel agent={agent} onDone={() => setSharing(false)} />}
      {error && <p role="alert" className="w-full text-sm text-flame">{t.failed}</p>}
    </li>
  );
}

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
      <ul className="max-h-64 overflow-y-auto rounded-xl border border-line bg-white p-1">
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

function AgentForm({ agent, connectors, apps, onDone }: {
  agent?: Agent;
  connectors: ConnectorName[];
  apps: MyApp[];
  onDone: () => void;
}) {
  const t = useT().agents;
  const language = useLanguage((s) => s.language); // a new agent: the app's language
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

  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const changes = {
      name,
      role: String(form.get("role")),
      system_prompt: String(form.get("system_prompt")),
      photo,
      // "" = the default of that kind
      connectors: Object.fromEntries(
        CONNECTOR_KINDS.map((kind) => [kind, Number(form.get(`connector_${kind}`)) || null]),
      ) as AgentConnectors,
      // A select that is not shown (nothing to choose) sends "": the default.
      models: Object.fromEntries(CONNECTOR_KINDS.map((kind) => [kind, String(form.get(`model_${kind}`) ?? "")])),
      language: String(form.get("language")) as Language,
      voice: String(form.get("voice") ?? ""),
      apps: form.getAll("apps").map(Number),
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

      <label className="flex flex-col gap-2">
        <span className="px-1 text-sm font-medium">{t.language}</span>
        <LanguageSelect name="language" defaultValue={agent?.language ?? language} className="self-start" />
        <span className="px-1 text-sm text-muted">{t.languageHint}</span>
      </label>

      <ConnectorFields agent={agent} connectors={connectors} />

      {apps.length > 0 && <AppChoice apps={apps} chosen={agent?.apps ?? []} />}

      {error && <p role="alert" className="text-sm text-flame">{error}</p>}

      <div className="flex gap-2">
        <button className={primaryButton} disabled={busy}>{busy ? t.saving : t.save}</button>
        <button type="button" className={ghostButton} onClick={onDone}>{t.cancel}</button>
      </div>
    </form>
  );
}

/** Per kind: which connector, and of what it allows the model and (TTS) a voice per language. */
function ConnectorFields({ agent, connectors }: { agent?: Agent; connectors: ConnectorName[] }) {
  const all = useT();
  const t = all.agents;
  const [chosen, setChosen] = useState(
    () => Object.fromEntries(CONNECTOR_KINDS.map((k) => [k, String(agent?.connectors?.[k] ?? "")])) as Record<ConnectorKind, string>,
  );
  // A saved choice the connector no longer allows shows as the default.
  const keep = (value: string | undefined, allowed: string[]) => (value && allowed.includes(value) ? value : "");

  return (
    <fieldset>
      <legend className="mb-2 px-1 text-sm font-medium">{t.connectors}</legend>
      <div className="grid gap-4 sm:grid-cols-3">
        {CONNECTOR_KINDS.map((kind) => {
          const options = connectors.filter((c) => c.kind === kind);
          const fallback = options.find((c) => c.is_default) ?? options[0];
          const current = options.find((c) => String(c.id) === chosen[kind]) ?? fallback;
          return (
            <div key={kind} className="flex flex-col gap-2">
              <Small label={all.connectors.kinds[kind]}>
                <select className={input} name={`connector_${kind}`} value={chosen[kind]}
                  onChange={(e) => setChosen({ ...chosen, [kind]: e.target.value })}>
                  <option value="">{t.useDefault.replace("{name}", fallback?.name ?? "–")}</option>
                  {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Small>
              {current && current.models.length > 1 && (
                <Small label={t.model}>
                  <select key={current.id} className={input} name={`model_${kind}`}
                    defaultValue={keep(agent?.models?.[kind], current.models)}>
                    <option value="">{t.standard} ({current.models[0]})</option>
                    {current.models.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </Small>
              )}
              {kind === "tts" && current && current.voices.length > 1 && (
                <Small label={t.voice}>
                  <select key={current.id} className={input} name="voice" defaultValue={keep(agent?.voice ?? undefined, current.voices)}>
                    <option value="">{t.standard}</option>
                    {current.voices.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </Small>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function Small({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="px-1 text-xs text-muted">{label}</span>
      {children}
    </label>
  );
}

// From this many apps on, the choice gets a search field.
const SEARCH_APPS_FROM = 6;

/** Which apps the agent may use: a list with icons, searchable when there are many.
 * Filtered-out apps stay in the form (hidden), so their tick is kept. */
function AppChoice({ apps, chosen }: { apps: MyApp[]; chosen: number[] }) {
  const t = useT().agents;
  const [query, setQuery] = useState("");
  return (
    <fieldset>
      <legend className="mb-1 px-1 text-sm font-medium">{t.apps}</legend>
      <p className="mb-2 px-1 text-sm text-muted">{t.appsHint}</p>
      {apps.length >= SEARCH_APPS_FROM && (
        // Enter in the search field must not save the agent.
        <div className="mb-2" onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}>
          <SearchInput value={query} onChange={setQuery} label={t.searchApps} />
        </div>
      )}
      <div className="grid max-h-80 gap-1.5 overflow-y-auto sm:grid-cols-2">
        {apps.map((a) => (
          <label key={a.id}
            className={`${matches(query, a.name) ? "flex" : "hidden"} cursor-pointer items-center gap-3 rounded-xl border border-line bg-white p-2 pr-3 text-sm transition hover:bg-field has-checked:border-lavender-deep/40 has-checked:bg-lavender-soft`}>
            <AppIcon icon={a.icon} category={a.category} />
            <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
            <input type="checkbox" name="apps" value={a.id} defaultChecked={chosen.includes(a.id)} className="size-4 shrink-0 accent-ink" />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
