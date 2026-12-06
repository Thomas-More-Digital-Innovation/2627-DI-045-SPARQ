import { useState, type FormEvent } from "react";
import { useLoaderData, useRevalidator } from "react-router";

import { Field } from "../../components/Field";
import { IconTile, type Tone } from "../../components/IconTile";
import { BoardIcon, CalendarIcon, CodeIcon, HomeIcon, PencilIcon, PlugIcon, TrashIcon } from "../../components/icons";
import {
  badge, badgeQuiet, badgeWarn, card, dangerButton, ghostButton, iconButton, input, primaryButton,
} from "../../components/ui";
import { useT } from "../../i18n";
import {
  ApiError, changeApp, createApp, deleteApp,
  type AppAccess, type AppAuth, type AppKind, type AppKindInfo, type ManagedApp,
} from "../../lib/api";

const KIND_LOOK: Record<AppKind, { icon: typeof PlugIcon; tone: Tone }> = {
  ics: { icon: CalendarIcon, tone: "teal" },
  trello: { icon: BoardIcon, tone: "lavender" },
  home_assistant: { icon: HomeIcon, tone: "ember" },
  github: { icon: CodeIcon, tone: "lavender" },
  mcp: { icon: PlugIcon, tone: "flame" },
};

function KindIcon({ kind, className = "" }: { kind: AppKind; className?: string }) {
  return <IconTile {...(KIND_LOOK[kind] ?? KIND_LOOK.mcp)} className={className} />;
}

/** What agents may do there: read (neutral), write after asking (fine), write directly (take note). */
function AccessBadge({ app }: { app: { access: AppAccess; confirm: boolean } }) {
  const t = useT().apps;
  if (app.access === "read") return <span className={badgeQuiet}>{t.readOnly}</span>;
  return app.confirm ? <span className={badge}>{t.writeConfirm}</span> : <span className={badgeWarn}>{t.writeDirect}</span>;
}

export function AppsError() {
  return <p role="alert" className="text-flame">{useT().apps.loadFailed}</p>;
}

/** Admins: ready-made integrations and MCP servers agents can use, and what agents may do there. */
export function Apps() {
  const t = useT().apps;
  const { apps, kinds } = useLoaderData<{ apps: ManagedApp[]; kinds: AppKindInfo[] }>(); // loaded by the route
  const [editing, setEditing] = useState<ManagedApp | AppKind | null>(null);
  // The choice of kinds is open while there are no apps yet, else behind the button.
  const [picking, setPicking] = useState(false);
  const showPicker = editing === null && (picking || apps.length === 0);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-2xl text-muted">{t.intro}</p>
        {editing === null && apps.length > 0 && !picking && (
          <button className={primaryButton} onClick={() => setPicking(true)}>+ {t.add}</button>
        )}
      </div>
      {showPicker && (
        <div className="mb-8">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-medium">{t.chooseKind}</p>
            {apps.length > 0 && <button className={ghostButton} onClick={() => setPicking(false)}>{t.cancel}</button>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[...kinds.map((k) => k.id), "mcp" as const].map((kind) => (
              <button key={kind} onClick={() => { setEditing(kind); setPicking(false); }}
                className={`${card} flex items-start gap-4 p-5 text-left transition hover:border-lavender-deep/40 hover:shadow-md focus-visible:outline-2 focus-visible:outline-lavender`}>
                <KindIcon kind={kind} />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium">{t.kinds[kind]}</span>
                  <span className="text-sm text-muted">{t.kindHints[kind]}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      {typeof editing === "string" && <AppForm kind={editing} kinds={kinds} onDone={() => setEditing(null)} />}
      {apps.length > 0 && (
        <ul className={`overflow-hidden ${card}`}>
        {apps.map((app) =>
          typeof editing === "object" && editing?.id === app.id ? (
            <li key={app.id} className="border-b border-line last:border-b-0">
              <AppForm app={app} kind={app.kind} kinds={kinds} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <Row key={app.id} app={app} onEdit={() => setEditing(app)} />
          ),
        )}
        </ul>
      )}
    </>
  );
}

function Row({ app, onEdit }: { app: ManagedApp; onEdit: () => void }) {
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
      <KindIcon kind={app.kind} className="hidden sm:flex" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {app.name}
          {/* The kind only when the name doesn't already say it. */}
          {app.name !== t.kinds[app.kind] && <span className={badgeQuiet}>{t.kinds[app.kind]}</span>}
          <AccessBadge app={app} />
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

function AppForm({ app, kind, kinds, onDone }: { app?: ManagedApp; kind: AppKind; kinds: AppKindInfo[]; onDone: () => void }) {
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

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "");
    const changes = {
      name: field("name"),
      access: canWrite ? access : "read" as const,
      confirm: access === "write" ? form.get("confirm") === "on" : true,
      auth,
      shared_token: auth === "shared" ? field("shared_token") : undefined,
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
        <KindIcon kind={kind} />
        <div>
          <h3 className="font-semibold">{app ? t.editTitle : t.kinds[kind]}</h3>
          <p className="text-sm text-muted">{app ? app.name : t.kindHints[kind]}</p>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.name}>
          <input className={input} name="name" defaultValue={app?.name ?? (info ? t.kinds[kind] : "")}
            placeholder={t.namePlaceholder} maxLength={60} required />
        </Field>
        {info?.admin_key && (
          <Field label={t.adminKey} hint={app?.has_admin_key ? t.adminKeyKept : t.adminKeyHints[kind]}>
            <input className={input} name="admin_key" type="password" autoComplete="off" maxLength={4096}
              required={!app?.has_admin_key} />
          </Field>
        )}
        {hasUrl && (
          <Field label={info ? t.serverUrl : t.url} hint={info ? t.serverUrlHints[kind] : t.urlHint}>
            <input className={input} type="url" value={url} onChange={(e) => setUrl(e.target.value)}
              placeholder={info ? "http://192.168.1.10:8123" : "https://example.com/mcp"} maxLength={500} required />
          </Field>
        )}
        <Field label={t.auth} hint={(kind === "ics" && t.authHints[`${auth}_link`]) || t.authHints[auth]}>
          <select className={input} value={auth} onChange={(e) => setAuth(e.target.value as AppAuth)}>
            {authKinds.map((a) => <option key={a} value={a}>{t.authKinds[a]}</option>)}
          </select>
        </Field>
        {auth === "shared" && (
          <Field label={kind === "ics" ? t.sharedLink : t.sharedToken}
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
