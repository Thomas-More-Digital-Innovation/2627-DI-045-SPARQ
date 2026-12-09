import { useState, type SubmitEvent } from "react";
import { useLoaderData, useRevalidator } from "react-router";

import { LockIcon, TrashIcon } from "../../components/icons";
import { LanguageSelect } from "../../components/LanguageSelect";
import { SearchInput } from "../../components/SearchInput";
import { card, dangerButton, ghostButton, iconButton, input, primaryButton } from "../../components/ui";
import { useT, type Language } from "../../i18n";
import { ApiError, changeUser, createUser, deleteUser, resetPassword, type ManagedUser, type NewUser } from "../../lib/api";
import { matches } from "../../lib/search";
import { useAuth } from "../../stores/auth";

export function Users() {
  const t = useT().manage;
  const users = useLoaderData<ManagedUser[]>(); // loaded by the route (listUsers)
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");

  const shown = users.filter((u) => matches(query, `${u.first_name} ${u.last_name}`, u.email));

  return (
    <>
      <p className="mb-6 text-muted">{t.usersIntro}</p>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <SearchInput value={query} onChange={setQuery} label={t.search} />
        {!adding && (
          <button className={primaryButton} onClick={() => setAdding(true)}>
            + {t.newUser}
          </button>
        )}
      </div>

      {adding && <NewUserForm onDone={() => setAdding(false)} />}

      <ul className={`overflow-hidden ${card}`}>
        {shown.map((user) => (
          <UserRow key={user.id} user={user} />
        ))}
        {shown.length === 0 && <li className="px-6 py-8 text-center text-muted">{t.noResults}</li>}
      </ul>
    </>
  );
}

export function UsersError() {
  return <p role="alert" className="text-flame">{useT().manage.loadFailed}</p>;
}

function UserRow({ user }: { user: ManagedUser }) {
  const t = useT().manage;
  // The backend refuses this too: admins cannot demote or delete themselves.
  const me = useAuth((s) => s.user?.email) === user.email;
  const { revalidate } = useRevalidator();
  const [confirming, setConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [error, setError] = useState(false);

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
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-5 py-4 last:border-b-0 sm:px-6">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lavender-soft text-sm font-medium text-lavender-deep">
        {user.first_name[0]}
        {user.last_name[0]}
      </span>
      {/* On phones the name gets the whole line; the settings go below it. */}
      <div className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] sm:basis-0">
        <p className="truncate font-medium">
          {user.first_name} {user.last_name}
          {me && <span className="ml-2 text-sm font-normal text-muted">({t.you})</span>}
        </p>
        <p className="truncate text-sm text-muted">{user.email}</p>
      </div>

      {confirming ? (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto" role="alertdialog" aria-label={t.delete}>
          <span className="text-sm">{t.confirmDelete.replace("{name}", user.first_name)}</span>
          <button className={dangerButton} onClick={() => act(() => deleteUser(user.id))}>
            {t.yes}
          </button>
          <button className={ghostButton} onClick={() => setConfirming(false)}>
            {t.no}
          </button>
        </div>
      ) : (
        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 min-[400px]:pl-14 sm:w-auto sm:pl-0">
          <LanguageSelect value={user.language} aria-label={`${t.language}: ${user.first_name}`}
            onChange={(language) => act(() => changeUser(user.id, { language }))} />
          <label className={`flex items-center gap-2 text-sm ${me ? "opacity-40" : "cursor-pointer"}`}>
            <input type="checkbox" role="switch" checked={user.is_admin} disabled={me} className="peer sr-only"
              onChange={(e) => act(() => changeUser(user.id, { is_admin: e.target.checked }))} />
            <span className="relative h-6 w-10 rounded-full bg-line transition peer-checked:bg-teal peer-focus-visible:ring-2 peer-focus-visible:ring-lavender after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow-sm after:transition peer-checked:after:translate-x-4" />
            {t.admin}
          </label>
          {/* Your own password: in Settings, with the current one. */}
          {!me && (
            <button className={`${iconButton} ml-auto text-muted hover:text-ink sm:ml-0`}
              onClick={() => { setResetting(true); setResetDone(false); }}
              aria-label={`${t.resetPassword}: ${user.first_name} ${user.last_name}`} title={t.resetPassword}>
              <LockIcon />
            </button>
          )}
          <button className={`${iconButton} text-muted hover:text-flame ${me ? "ml-auto sm:ml-0" : ""}`} disabled={me}
            onClick={() => setConfirming(true)} aria-label={`${t.delete}: ${user.first_name} ${user.last_name}`} title={t.delete}>
            <TrashIcon />
          </button>
        </div>
      )}
      {resetting && <ResetPassword user={user} onDone={(done) => { setResetting(false); setResetDone(done); }} />}
      {resetDone && (
        <p role="status" className="w-full text-sm text-teal">✓ {t.passwordReset.replace("{name}", user.first_name)}</p>
      )}
      {error && <p role="alert" className="w-full text-sm text-flame">{t.failed}</p>}
    </li>
  );
}

/** A new password for someone who forgot theirs: tell it to them yourself; they can change it in Settings. */
function ResetPassword({ user, onDone }: { user: ManagedUser; onDone: (done: boolean) => void }) {
  const t = useT().manage;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await resetPassword(user.id, String(new FormData(e.currentTarget).get("password")));
      onDone(true);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 422 ? t.invalidPassword : t.failed);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex w-full flex-wrap items-center gap-2">
      <input className={`${input} min-w-0 flex-1`} name="password" type="password" autoComplete="new-password"
        minLength={12} maxLength={1024} required placeholder={t.newPassword}
        aria-label={`${t.newPassword}: ${user.first_name} ${user.last_name}`} />
      <button className={primaryButton} disabled={busy}>{t.setPassword}</button>
      <button type="button" className={ghostButton} onClick={() => onDone(false)}>{t.cancel}</button>
      <p className="w-full text-sm text-muted">{t.resetHint}</p>
      {error && <p role="alert" className="w-full text-sm text-flame">{error}</p>}
    </form>
  );
}

function NewUserForm({ onDone }: { onDone: () => void }) {
  const t = useT().manage;
  const { revalidate } = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const user: NewUser = {
      email: String(form.get("email")),
      password: String(form.get("password")),
      first_name: String(form.get("first_name")),
      last_name: String(form.get("last_name")),
      language: form.get("language") as Language,
      is_admin: form.get("is_admin") === "on",
    };
    setBusy(true);
    setError(null);
    try {
      await createUser(user);
      await revalidate();
      onDone();
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setError({ 409: t.exists, 422: t.invalid }[status] ?? t.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`mb-6 flex flex-col gap-4 p-6 ${card}`}>
      <h2 className="text-lg font-semibold">{t.newUser}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <input className={input} name="first_name" placeholder={t.firstName} aria-label={t.firstName}
          maxLength={100} required autoComplete="off" />
        <input className={input} name="last_name" placeholder={t.lastName} aria-label={t.lastName}
          maxLength={100} required autoComplete="off" />
        <input className={input} name="email" type="email" placeholder={t.email} aria-label={t.email}
          maxLength={254} required autoComplete="off" />
        <input className={input} name="password" type="password" placeholder={t.password} aria-label={t.password}
          minLength={12} maxLength={1024} required autoComplete="new-password" />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 text-sm text-muted">
          {t.language}
          <LanguageSelect name="language" className="text-ink" />
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" name="is_admin" className="size-4 accent-ink" />
          {t.makeAdmin}
        </label>
      </div>

      {error && <p role="alert" className="text-sm text-flame">{error}</p>}

      <div className="flex gap-2">
        <button className={primaryButton} disabled={busy}>
          {busy ? t.creating : t.create}
        </button>
        <button type="button" className={ghostButton} onClick={onDone}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
