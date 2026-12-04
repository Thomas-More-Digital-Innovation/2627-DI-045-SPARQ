import { useAuth, type User } from "../stores/auth";

const UNREACHABLE = "Sparq is niet bereikbaar. Draait de backend?";

async function post(path: string, body?: unknown) {
  return fetch(path, {
    method: "POST",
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
  const res = await post("/auth/login", { email, password }).catch(() => {
    throw new Error(UNREACHABLE);
  });
  if (!res.ok) {
    const { detail } = await res.json().catch(() => ({ detail: null }));
    throw new Error(typeof detail === "string" ? detail : UNREACHABLE);
  }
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
