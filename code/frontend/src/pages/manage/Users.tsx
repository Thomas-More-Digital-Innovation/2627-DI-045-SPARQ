import { useState, type FormEvent } from "react";
import { useLoaderData, useRevalidator } from "react-router";

import { LanguageSelect } from "../../components/LanguageSelect";
import { ghostButton, input, primaryButton } from "../../components/ui";
import { useT, type Language } from "../../i18n";
import { ApiError, changeUser, createUser, deleteUser, type ManagedUser, type NewUser } from "../../lib/api";
import { useAuth } from "../../stores/auth";

const card = "rounded-[2rem] bg-white shadow-[0_20px_60px_-20px_rgb(29_27_34/0.15)]";

export function Users() {
  const t = useT().manage;
  const users = useLoaderData<ManagedUser[]>(); // loaded by the route (listUsers)
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const shown = users.filter((u) => `${u.first_name} ${u.last_name} ${u.email}`.toLowerCase().includes(q));

  return (
    <>
      <p className="mb-6 text-muted">{t.usersIntro}</p>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <span className="relative min-w-60 flex-1">
          <SearchIcon />
          <input className={`${input} pl-11`} type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder={t.search} aria-label={t.search} />
        </span>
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
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lavender-soft text-sm font-medium">
        {user.first_name[0]}
        {user.last_name[0]}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {user.first_name} {user.last_name}
          {me && <span className="ml-2 text-sm font-normal text-muted">({t.you})</span>}
        </p>
        <p className="truncate text-sm text-muted">{user.email}</p>
      </div>

      {confirming ? (
        <div className="flex items-center gap-2" role="alertdialog" aria-label={t.delete}>
          <span className="text-sm">{t.confirmDelete.replace("{name}", user.first_name)}</span>
          <button className="rounded-full bg-flame px-4 py-2 text-sm font-medium text-white transition hover:bg-flame/85"
            onClick={() => act(() => deleteUser(user.id))}>
            {t.yes}
          </button>
          <button className={ghostButton} onClick={() => setConfirming(false)}>
            {t.no}
          </button>
        </div>
      ) : (
        <>
          <LanguageSelect value={user.language} aria-label={`${t.language}: ${user.first_name}`}
            onChange={(language) => act(() => changeUser(user.id, { language }))} />
          <label className={`flex items-center gap-2 text-sm ${me ? "opacity-40" : "cursor-pointer"}`}>
            <input type="checkbox" role="switch" checked={user.is_admin} disabled={me} className="peer sr-only"
              onChange={(e) => act(() => changeUser(user.id, { is_admin: e.target.checked }))} />
            <span className="relative h-6 w-10 rounded-full bg-line transition peer-checked:bg-teal peer-focus-visible:ring-2 peer-focus-visible:ring-lavender after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow-sm after:transition peer-checked:after:translate-x-4" />
            {t.admin}
          </label>
          <button className={`${ghostButton} px-3`} disabled={me} onClick={() => setConfirming(true)}
            aria-label={`${t.delete}: ${user.first_name} ${user.last_name}`} title={t.delete}>
            <TrashIcon />
          </button>
        </>
      )}
      {error && <p role="alert" className="w-full text-sm text-flame">{t.failed}</p>}
    </li>
  );
}

function NewUserForm({ onDone }: { onDone: () => void }) {
  const t = useT().manage;
  const { revalidate } = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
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

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden
      className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 fill-none stroke-current stroke-[1.8] text-muted">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" strokeLinecap="round" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-5 fill-none stroke-current stroke-[1.8]">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
