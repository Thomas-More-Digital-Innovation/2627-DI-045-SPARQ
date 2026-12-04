import { texts } from "../i18n";
import { useAuth, type User } from "../stores/auth";

async function post(path: string, body?: unknown, method = "POST") {
  return fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

/** The current user, or null when not logged in (or the backend is down). Also fills the store. */
export async function fetchMe(): Promise<User | null> {
  let user: User | null = null;
  try {
    const res = await fetch("/auth/me");
    if (res.ok) user = (await res.json()) as User;
  } catch {
    // Network error: treat as logged out; the login page says what is wrong.
  }
  useAuth.getState().setUser(user);
  return user;
}

export async function login(email: string, password: string): Promise<User> {
  const t = texts().login;
  const res = await post("/auth/login", { email, password }).catch(() => {
    throw new Error(t.unreachable);
  });
  if (!res.ok) {
    // By status, not the server's message: that one is always English.
    throw new Error({ 401: t.wrong, 422: t.wrong, 429: t.tooMany }[res.status] ?? t.unreachable);
  }
  const user = (await res.json()) as User;
  useAuth.getState().setUser(user);
  return user;
}

export type Settings = Partial<Pick<User, "first_name" | "last_name" | "language">>;

/** Saves the user's own settings; returns (and stores) the updated user. */
export async function updateMe(settings: Settings): Promise<User> {
  const res = await post("/auth/me", settings, "PATCH");
  if (!res.ok) throw new Error(String(res.status));
  const user = (await res.json()) as User;
  useAuth.getState().setUser(user);
  return user;
}

/** Ends the session on the server; clears the local user even if that fails. */
export async function logout() {
  try {
    await post("/auth/logout");
  } finally {
    useAuth.getState().setUser(null);
  }
}
