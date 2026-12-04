import { texts, type Language } from "../i18n";
import { useAuth, type User } from "../stores/auth";

/** A failed request; status 0 means the backend could not be reached. */
export class ApiError extends Error {
  status: number;
  constructor(status: number) {
    super(`Request failed (${status})`);
    this.status = status;
  }
}

/** JSON in, JSON out. Throws ApiError. */
async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError(0);
  });
  if (!res.ok) throw new ApiError(res.status);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** The current user, or null when not logged in (or the backend is down). Also fills the store. */
export async function fetchMe(): Promise<User | null> {
  const user = await send<User>("GET", "/auth/me").catch(() => null);
  useAuth.getState().setUser(user);
  return user;
}

export async function login(email: string, password: string): Promise<User> {
  const t = texts().login;
  try {
    const user = await send<User>("POST", "/auth/login", { email, password });
    useAuth.getState().setUser(user);
    return user;
  } catch (e) {
    // By status, not the server's message: that one is always English.
    const status = e instanceof ApiError ? e.status : 0;
    throw new Error({ 401: t.wrong, 422: t.wrong, 429: t.tooMany }[status] ?? t.unreachable, { cause: e });
  }
}

/** Ends the session on the server; clears the local user even if that fails. */
export async function logout() {
  try {
    await send("POST", "/auth/logout");
  } finally {
    useAuth.getState().setUser(null);
  }
}

export interface Profile {
  first_name?: string;
  last_name?: string;
  language?: Language;
}

/** Saves the user's own name and language; returns (and stores) the updated user. */
export async function updateMe(changes: Profile): Promise<User> {
  const user = await send<User>("PATCH", "/auth/me", changes);
  useAuth.getState().setUser(user);
  return user;
}

// --- Admin -----------------------------------------------------------------------

export type ManagedUser = User & { id: number };
export type NewUser = Required<Profile> & { email: string; password: string; is_admin: boolean };

export const listUsers = () => send<ManagedUser[]>("GET", "/admin/users");
export const createUser = (user: NewUser) => send<ManagedUser>("POST", "/admin/users", user);

export const deleteUser = (id: number) => send<void>("DELETE", `/admin/users/${id}`);

export async function changeUser(id: number, changes: Profile & { is_admin?: boolean }): Promise<ManagedUser> {
  const changed = await send<ManagedUser>("PATCH", `/admin/users/${id}`, changes);
  // An admin changing themselves: the app follows (e.g. their language).
  if (changed.email === useAuth.getState().user?.email) useAuth.getState().setUser(changed);
  return changed;
}
