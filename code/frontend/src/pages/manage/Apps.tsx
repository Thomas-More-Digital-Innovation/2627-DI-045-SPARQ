import { useState, type SubmitEvent } from "react";
import { useLoaderData, useRevalidator } from "react-router";

import { ExpiryBadge, ExpiryField } from "../../components/Expiry";
import { Field } from "../../components/Field";
import { AppIcon, byCategory } from "../../components/AppIcon";
import { PencilIcon, TrashIcon } from "../../components/icons";
import { SearchInput } from "../../components/SearchInput";
import { GroupTitle, Sheet } from "../../components/Sheet";
import {
  badge, badgeQuiet, badgeWarn, card, dangerButton, ghostButton, iconButton, input, primaryButton,
} from "../../components/ui";
import { useT } from "../../i18n";
import {
  ApiError, changeApp, createApp, deleteApp,
  type AppAccess, type AppAuth, type AppKind, type AppKindInfo, type ManagedApp,
} from "../../lib/api";
import { matches } from "../../lib/search";

/** What agents may do there: read (neutral), write after asking (fine), write directly (take note). */
function AccessBadge({ app }: { app: { access: AppAccess; confirm: boolean } }) {
  const t = useT().apps;
  if (app.access === "read") return <span className={badgeQuiet}>{t.readOnly}</span>;
  return app.confirm ? <span className={badge}>{t.writeConfirm}</span> : <span className={badgeWarn}>{t.writeDirect}</span>;
}

export function AppsError() {
  return <p role="alert" className="text-flame">{useT().apps.loadFailed}</p>;
}

// From this many apps on, the list gets a search field.
const SEARCH_FROM = 6;

/** How a kind of app shows: integrations describe themselves (backend), MCP is ours. */
type Look = { id: AppKind; name: string; description: string; category: string; icon: string };

/** Admins: ready-made integrations and MCP servers agents can use, and what agents may do there.
 * Built for many: a catalogue to add from, the list grouped by category and searchable. */
export function Apps() {
  const t = useT().apps;
  const { apps, kinds } = useLoaderData<{ apps: ManagedApp[]; kinds: AppKindInfo[] }>(); // loaded by the route
  const [editing, setEditing] = useState<ManagedApp | AppKind | null>(null);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");
  const catalog: Look[] = [
    ...kinds,
    { id: "mcp", name: t.mcpName, description: t.mcpDescription, category: "custom", icon: "plug" },
  ];
  // A kind the backend no longer offers still shows, plainly.
  const look = (kind: AppKind): Look =>
    catalog.find((c) => c.id === kind) ?? { id: kind, name: kind, description: "", category: "other", icon: "plug" };
  const shown = apps.filter((a) => matches(query, a.name, look(a.kind).name));
  const groups = byCategory(shown, (a) => look(a.kind).category);

  return (
    <>
      <p className="mb-6 max-w-2xl text-muted">{t.intro}</p>
      {(apps.length > 0 || editing !== null) && (
        <div className="mb-6 flex flex-wrap items-center gap-3">
          {apps.length >= SEARCH_FROM && <SearchInput value={query} onChange={setQuery} label={t.searchApps} />}
          {editing === null && (
            <button className={`${primaryButton} ml-auto`} onClick={() => setPicking(true)}>+ {t.add}</button>
          )}
        </div>
      )}
      {picking && (
        <Catalog entries={catalog} onClose={() => setPicking(false)}
          onChoose={(kind) => { setPicking(false); setEditing(kind); }} />
      )}
      {typeof editing === "string" && (
        <AppForm kind={editing} look={look(editing)} kinds={kinds} onDone={() => setEditing(null)} />
      )}

      {apps.length === 0 && editing === null && (
        <div className={`${card} flex flex-col items-center px-6 py-12 text-center`}>
          <AppIcon icon="plug" category="custom" />
          <h3 className="mt-4 font-semibold">{t.emptyTitle}</h3>
          <p className="mt-1 mb-6 max-w-sm text-sm text-muted">{t.emptyBody}</p>
          <button className={primaryButton} onClick={() => setPicking(true)}>+ {t.add}</button>
        </div>
      )}
      {groups.map((group) => (
        <section key={group.category} className="mb-6">
          {groups.length > 1 && (
            <h3 className="mb-2 px-1 text-xs font-medium tracking-wide text-muted uppercase">
              {t.categories[group.category]} · {group.items.length}
            </h3>
          )}
          <ul className={`overflow-hidden ${card}`}>
            {group.items.map((app) =>
              typeof editing === "object" && editing?.id === app.id ? (
                <li key={app.id} className="border-b border-line last:border-b-0">
                  <AppForm app={app} kind={app.kind} look={look(app.kind)} kinds={kinds} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <Row key={app.id} app={app} look={look(app.kind)} onEdit={() => setEditing(app)} />
              ),
            )}
          </ul>
        </section>
      ))}
      {apps.length > 0 && shown.length === 0 && <p className="py-8 text-center text-muted">{t.noMatch}</p>}
    </>
  );
}

/** Everything that can be added, by category and searchable; Enter takes the first match. */
function Catalog({ entries, onChoose, onClose }: { entries: Look[]; onChoose: (kind: AppKind) => void; onClose: () => void }) {
  const t = useT().apps;
  const [query, setQuery] = useState("");
  const found = entries.filter((e) => matches(query, e.name, e.description));

  return (
    <Sheet title={t.chooseKind} onClose={onClose} wide>
      <form className="px-5 pt-4 pb-2" onSubmit={(e) => { e.preventDefault(); if (found[0]) onChoose(found[0].id); }}>
        <SearchInput value={query} onChange={setQuery} label={t.searchCatalog} />
      </form>
      <div className="overflow-y-auto px-3">
        {byCategory(found, (e) => e.category).map((group) => (
          <section key={group.category} className="mt-3">
            <GroupTitle title={t.categories[group.category]} />
            <ul className="grid gap-1 sm:grid-cols-2">
              {group.items.map((entry) => (
                <li key={entry.id}>
                  <button onClick={() => onChoose(entry.id)}
                    className="flex w-full items-start gap-3 rounded-xl p-2.5 text-left transition hover:bg-field focus-visible:outline-2 focus-visible:outline-lavender">
                    <AppIcon icon={entry.icon} category={entry.category} />
                    <span className="min-w-0">
                      <span className="block font-medium">{entry.name}</span>
                      <span className="line-clamp-2 text-sm text-muted">{entry.description}</span>
                    </span>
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

function Row({ app, look, onEdit }: { app: ManagedApp; look: Look; onEdit: () => void }) {
  const t = useT().apps;
  const { revalidate } = useRevalidator();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(false);

  async function remove() {
    setError(false);
    try {
      await deleteApp(app.id);
      await revalidate();
    } catch {
      setError(true);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-5 py-4 last:border-b-0 sm:px-6">
      <AppIcon icon={look.icon} category={look.category} className="hidden sm:flex" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {app.name}
          {/* The kind only when the name doesn't already say it. */}
          {app.name !== look.name && <span className={badgeQuiet}>{look.name}</span>}
          <AccessBadge app={app} />
          <ExpiryBadge date={app.key_expires_on} />
        </p>
        <p className="truncate text-sm text-muted">
          {[t.authKinds[app.auth], app.url].filter(Boolean).join(" · ")}
        </p>
      </div>
      {confirming ? (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto" role="alertdialog" aria-label={t.delete}>
          <span className="text-sm">{t.confirmDelete.replace("{name}", app.name)}</span>
          <button className={dangerButton} onClick={remove}>{t.yes}</button>
          <button className={ghostButton} onClick={() => setConfirming(false)}>{t.no}</button>
        </div>
      ) : (
        <div className="flex text-muted">
          <button className={`${iconButton} hover:text-ink`} title={t.edit} aria-label={`${t.edit}: ${app.name}`} onClick={onEdit}>
            <PencilIcon />
          </button>
          <button className={`${iconButton} hover:text-flame`} title={t.delete} aria-label={`${t.delete}: ${app.name}`}
            onClick={() => setConfirming(true)}>
            <TrashIcon />
          </button>
        </div>
      )}
      {error && <p role="alert" className="w-full text-sm text-flame">{t.failed}</p>}
    </li>
  );
}

function AppForm({ app, kind, look, kinds, onDone }: {
  app?: ManagedApp;
  kind: AppKind;
  look: Look;
  kinds: AppKindInfo[];
  onDone: () => void;
}) {
  const t = useT().apps;
  const { revalidate } = useRevalidator();
  const info = kinds.find((k) => k.id === kind); // undefined: an MCP server
  const [url, setUrl] = useState(app?.url ?? "");
  const [auth, setAuth] = useState<AppAuth>(app?.auth ?? (info ? "token" : "oauth"));
  const [access, setAccess] = useState<AppAccess>(app?.access ?? "read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canWrite = info ? info.can_write : true;
  // Users' logins belong to the server they were made for (the backend logs them out).
  const hasUrl = !info || info.admin_url;
  const urlChanged = !!app && hasUrl && url.trim() !== app.url;
  const logsOut = app && (urlChanged || auth !== app.auth);
  // Secrets are never sent to a new address: they are entered again (the backend clears them).
  const sharedKept = !!app?.has_shared_token && app.auth === "shared" && !urlChanged;
  const authKinds = info ? (["token", "shared"] as const) : (["oauth", "token", "shared", "none"] as const);
  // A secret of the admin's that can expire: the API key or the shared token (main fields), or the
  // OAuth client secret of an MCP server (its date sits next to it, under the advanced settings).
  const keyExpiry = !!info?.admin_key || auth === "shared";
  const secretExpiry = !info && auth === "oauth";

  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "");
    const changes = {
      name: field("name"),
      access: canWrite ? access : "read" as const,
      confirm: access === "write" ? form.get("confirm") === "on" : true,
      auth,
      shared_token: auth === "shared" ? field("shared_token") : undefined,
      key_expires_on: keyExpiry || secretExpiry ? field("key_expires_on") || null : null,
      url: hasUrl ? url.trim() : undefined,
      ...(info
        ? { admin_key: info.admin_key ? field("admin_key") : undefined }
        : {
            client_id: auth === "oauth" ? field("client_id") : undefined,
            client_secret: auth === "oauth" ? field("client_secret") : undefined,
          }),
    };
    setBusy(true);
    setError(null);
    try {
      await (app ? changeApp(app.id, changes) : createApp({ ...changes, kind }));
      await revalidate();
      onDone();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 422 ? t.invalid : t.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className={`${app ? "" : `${card} mb-4`} flex flex-col gap-4 p-6`}>
      <div className="flex items-start gap-4">
        <AppIcon icon={look.icon} category={look.category} />
        <div>
          <h3 className="font-semibold">{app ? t.editTitle : look.name}</h3>
          <p className="text-sm text-muted">{app ? app.name : look.description}</p>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.name}>
          <input className={input} name="name" defaultValue={app?.name ?? (info ? look.name : "")}
            placeholder={t.namePlaceholder} maxLength={60} required />
        </Field>
        {info?.admin_key && (
          <Field label={t.adminKey} hint={app?.has_admin_key ? t.adminKeyKept : info.admin_key_hint ?? undefined}>
            <input className={input} name="admin_key" type="password" autoComplete="off" maxLength={4096}
              required={!app?.has_admin_key} />
          </Field>
        )}
        {hasUrl && (
          <Field label={info ? t.serverUrl : t.url} hint={info ? info.url_hint ?? undefined : t.urlHint}>
            <input className={input} type="url" value={url} onChange={(e) => setUrl(e.target.value)}
              placeholder={info ? "http://192.168.1.10:8123" : "https://example.com/mcp"} maxLength={500} required />
          </Field>
        )}
        <Field label={t.auth} hint={(info?.token_is_url && t.authHints[`${auth}_link`]) || t.authHints[auth]}>
          <select className={input} value={auth} onChange={(e) => setAuth(e.target.value as AppAuth)}>
            {authKinds.map((a) => <option key={a} value={a}>{t.authKinds[a]}</option>)}
          </select>
        </Field>
        {auth === "shared" && (
          <Field label={info?.token_is_url ? t.sharedLink : t.sharedToken}
            hint={sharedKept ? t.sharedKept : t.sharedHint}>
            <input className={input} name="shared_token" type="password" autoComplete="off" maxLength={4096}
              required={!sharedKept} />
          </Field>
        )}
        <Field label={t.access} hint={canWrite ? undefined : t.readOnlyKind}>
          <select className={input} value={canWrite ? access : "read"} disabled={!canWrite}
            onChange={(e) => setAccess(e.target.value as AppAccess)}>
            <option value="read">{t.readOnly}</option>
            <option value="write">{t.readWrite}</option>
          </select>
        </Field>
        {keyExpiry && <ExpiryField name="key_expires_on" initial={app?.key_expires_on} hint={t.expiryHint} />}
      </div>
      {canWrite && access === "write" && (
        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <input type="checkbox" name="confirm" defaultChecked={app?.confirm ?? true} className="mt-0.5 size-4 accent-ink" />
          <span>{t.confirm}<span className="block text-muted">{t.confirmHint}</span></span>
        </label>
      )}
      {info && (
        <p className="text-sm text-muted">
          {t.tools}: {info.tools.filter((x) => access === "write" || x.read_only).map((x) => x.name.replaceAll("_", " ")).join(", ")}
        </p>
      )}
      {!info && auth === "oauth" && (
        <details className="rounded-xl border border-line bg-field/50 px-4 py-3 text-sm" open={!!app?.client_id}>
          <summary className="cursor-pointer text-muted">{t.advanced}</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <Field label={t.clientId} hint={t.clientIdHint}>
              <input className={input} name="client_id" defaultValue={app?.client_id ?? ""} maxLength={500} autoComplete="off" />
            </Field>
            <Field label={t.clientSecret} hint={app?.has_client_secret && !urlChanged ? t.secretKept : undefined}>
              <input className={input} name="client_secret" type="password" maxLength={4096} autoComplete="off" />
            </Field>
            <ExpiryField name="key_expires_on" initial={app?.key_expires_on} hint={t.secretExpiryHint} />
          </div>
        </details>
      )}
      {logsOut && <p className="rounded-xl bg-ember-soft px-4 py-3 text-sm text-ember-deep ring-1 ring-ember/30 ring-inset">{t.logsOut}</p>}
      {error && <p role="alert" className="text-sm text-flame">{error}</p>}
      <div className="flex gap-2">
        <button className={primaryButton} disabled={busy}>{busy ? t.saving : t.save}</button>
        <button type="button" className={ghostButton} onClick={onDone}>{t.cancel}</button>
      </div>
    </form>
  );
}
