import { useEffect, useState, type SubmitEvent } from "react";
import { useSearchParams } from "react-router";

import { badge, badgeWarn, card, ghostButton, input, primaryButton, secondaryButton } from "../components/ui";
import { AppIcon } from "../components/AppIcon";
import { ExpiryBadge } from "../components/Expiry";
import { useT } from "../i18n";
import { ApiError, connectApp, disconnectApp, listMyApps, setAppToken, type MyApp } from "../lib/api";

/** Settings: connect your own account to the apps your agents use (shared or login-free apps need nothing). */
export function MyApps() {
  const t = useT().myApps;
  const [apps, setApps] = useState<MyApp[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Back from an OAuth login: ?app=connected or ?app=failed
  const [params, setParams] = useSearchParams();
  const result = params.get("app");

  const own = (a: MyApp) => a.auth === "oauth" || a.auth === "token";
  // Connected but no longer used: still listed, so you can disconnect.
  const load = () => listMyApps().then((all) => setApps(all.filter((a) => own(a) && (a.used || a.connected))),
    () => setFailed(true));
  useEffect(() => {
    load();
  }, []);

  if (apps !== null && apps.length === 0) return null; // no apps set up: nothing to connect
  return (
    <section className="mt-12">
      <h2 className="text-xl font-semibold">{t.title}</h2>
      <p className="mt-1 mb-4 text-muted">{t.intro}</p>
      {result && (
        <p role="status" className={`mb-4 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm ${
          result === "connected" ? "bg-teal-soft" : "bg-ember-soft"}`}>
          {result === "connected" ? t.connectedNow : t.connectFailed}
          <button className="text-muted hover:text-ink" aria-label={t.close} onClick={() => setParams({})}>×</button>
        </p>
      )}
      {failed && <p role="alert" className="text-flame">{t.loadFailed}</p>}
      <ul className={`overflow-hidden ${card}`}>
        {apps === null && !failed && <li className="px-6 py-4 text-muted">…</li>}
        {apps?.map((app) => <Row key={app.id} app={app} onChange={load} />)}
      </ul>
    </section>
  );
}

function Row({ app, onChange }: { app: MyApp; onChange: () => void }) {
  const t = useT().myApps;
  const expiry = useT().expiry;
  const [entering, setEntering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setEntering(false);
      onChange();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 422 && app.token_is_url ? t.badLink : t.failed);
    } finally {
      setBusy(false);
    }
  }

  async function login() {
    setBusy(true);
    setError(null);
    try {
      window.location.assign((await connectApp(app.id)).url); // the app's own login page
    } catch {
      setError(t.failed);
      setBusy(false);
    }
  }

  function saveToken(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const token = String(form.get("token"));
    act(() => setAppToken(app.id, token, String(form.get("expires_on") ?? "") || null));
  }

  const rights = app.access === "read" ? t.readOnly : app.confirm ? t.writeConfirm : t.writeDirect;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-5 py-4 last:border-b-0 sm:px-6">
      <AppIcon icon={app.icon} category={app.category} />
      {/* Phones: name and status take the line, the button goes below. */}
      <div className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] sm:basis-0">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {app.name}
          <span className={app.connected ? badge : badgeWarn}>{app.connected ? t.connected : t.notConnected}</span>
          {app.connected && <ExpiryBadge date={app.expires_on} />}
        </p>
        <p className="text-sm text-muted">{rights}</p>
      </div>
      {!entering && (
        <div className="flex gap-1 pl-[3.25rem] sm:pl-0">{app.connected ? (
          <>
            {/* A new token (e.g. before the old one expires) without disconnecting first. */}
            {app.auth === "token" && (
              <button className={ghostButton} onClick={() => setEntering(true)}>{t.replace}</button>
            )}
            <button className={ghostButton} disabled={busy} onClick={() => act(() => disconnectApp(app.id))}>{t.disconnect}</button>
          </>
        ) : app.auth === "oauth" ? (
          <button className={secondaryButton} disabled={busy} onClick={login}>{t.connect}</button>
        ) : (
          <button className={secondaryButton} onClick={() => setEntering(true)}>{t.connect}</button>
        )}</div>
      )}
      {entering && (
        <form onSubmit={saveToken} className="flex w-full flex-wrap gap-2">
          {(app.how_to || app.token_url) && (
            <p className="w-full text-sm text-muted">
              {app.how_to}{" "}
              {app.token_url && (
                <a href={app.token_url} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline">
                  {t.getToken}
                </a>
              )}
            </p>
          )}
          {/* A secret link (ICS) or token: hidden like a password. */}
          <input className={`${input} min-w-0 flex-1`} name="token" type="password" autoComplete="off"
            placeholder={app.placeholder ?? t.tokenPlaceholder} maxLength={4096} required aria-label={t.enterToken} />
          {/* Tokens can expire; a calendar's secret link does not. */}
          {!app.token_is_url && (
            <label className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="font-medium">{expiry.label}</span>
              <input className={`${input} w-auto`} name="expires_on" type="date" />
              <span className="text-muted">{expiry.tokenHint}</span>
            </label>
          )}
          <button className={primaryButton} disabled={busy}>{t.save}</button>
          <button type="button" className={ghostButton} onClick={() => setEntering(false)}>{t.cancel}</button>
        </form>
      )}
      {error && <p role="alert" className="w-full text-sm text-flame">{error}</p>}
    </li>
  );
}
