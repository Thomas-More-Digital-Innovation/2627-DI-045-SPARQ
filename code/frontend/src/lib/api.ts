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
    await send("POST", "/auth/logout", {}); // a body, so it is sent as JSON (see app/guard.py)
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

/** Your own password, with the current one. Your other sessions end; this one stays.
 * Throws ApiError: 403 wrong current password, 422 new one too short, 429 too many attempts. */
export const changePassword = (currentPassword: string, newPassword: string) =>
  send<void>("POST", "/auth/password", { current_password: currentPassword, new_password: newPassword });

// --- Admin -----------------------------------------------------------------------

export type ManagedUser = User & { id: number };
export type NewUser = Required<Profile> & { email: string; password: string; is_admin: boolean };

export const listUsers = () => send<ManagedUser[]>("GET", "/admin/users");
export const createUser = (user: NewUser) => send<ManagedUser>("POST", "/admin/users", user);

export const deleteUser = (id: number) => send<void>("DELETE", `/admin/users/${id}`);
/** Admins: someone else's password (forgotten). Every session of theirs ends. */
export const resetPassword = (id: number, password: string) =>
  send<void>("PUT", `/admin/users/${id}/password`, { password });

export async function changeUser(id: number, changes: Profile & { is_admin?: boolean }): Promise<ManagedUser> {
  const changed = await send<ManagedUser>("PATCH", `/admin/users/${id}`, changes);
  // An admin changing themselves: the app follows (e.g. their language).
  if (changed.email === useAuth.getState().user?.email) useAuth.getState().setUser(changed);
  return changed;
}

// --- Agents ----------------------------------------------------------------------

export interface Agent {
  id: number;
  name: string;
  role: string | null; // job title, e.g. "Career coach"
  mine: boolean; // yours: you may change and delete it
  can_share: boolean; // yours, and you are an admin
  shared_with: number[] | null; // user ids, only for the owner
  shared_by: string | null; // first name of the owner, for agents shared with you
  system_prompt: string | null; // only for the owner
  photo_url: string | null;
  connectors: AgentConnectors | null; // only for the owner
  models: Partial<Record<ConnectorKind, string>> | null; // only for the owner; missing: connector's first
  language: Language; // the agent speaks and listens in this language
  voice: string | null; // only for the owner; null: the default
  apps: number[]; // app connectors it may use
}

/** Per kind the chosen connector id; null = the default. */
export type AgentConnectors = Record<ConnectorKind, number | null>;

/** photo: a data URL to set it, "" to remove it, undefined to keep it. */
export interface AgentChanges {
  name?: string;
  role?: string; // "" clears it
  system_prompt?: string;
  photo?: string;
  connectors?: AgentConnectors;
  models?: Partial<Record<ConnectorKind, string>>; // one of the connector's models; "" = its first
  language?: Language;
  voice?: string; // one of the TTS connector's voices; "" = the default
  apps?: number[];
}

export const listAgents = () => send<Agent[]>("GET", "/api/agents");
/** Always the user's own, and private: an admin can share it afterwards. */
export const createAgent = (agent: AgentChanges) => send<Agent>("POST", "/api/agents", agent);
export const changeAgent = (id: number, changes: AgentChanges) => send<Agent>("PATCH", `/api/agents/${id}`, changes);
export const deleteAgent = (id: number) => send<void>("DELETE", `/api/agents/${id}`);
/** Admins, own agents: exactly these users may talk to it ([] = private again). */
export const shareAgent = (id: number, userIds: number[]) =>
  send<Agent>("PUT", `/api/agents/${id}/shares`, { user_ids: userIds });

// --- Conversations ---------------------------------------------------------------

/** A past conversation: only its summary is kept, never what was said. */
export interface Conversation {
  id: number;
  agent_id: number | null; // null: the agent was deleted
  agent_name: string;
  started_at: string; // ISO, UTC
  ended_at: string;
  summary: string | null; // null: no summary could be made
}

export const listConversations = () => send<Conversation[]>("GET", "/api/conversations");
export const deleteConversation = (id: number) => send<void>("DELETE", `/api/conversations/${id}`);

// --- AI connectors ---------------------------------------------------------------

export const CONNECTOR_KINDS = ["llm", "stt", "tts"] as const;
export type ConnectorKind = (typeof CONNECTOR_KINDS)[number];

/** What an agent can choose from (everyone logged in). */
export interface ConnectorName {
  id: number;
  kind: ConnectorKind;
  name: string;
  is_default: boolean;
  models: string[]; // allowed; the first is the default
  voices: string[]; // TTS: allowed
}
export const listConnectorNames = () => send<ConnectorName[]>("GET", "/api/connectors");

/** A provider from the backend's catalog: which fields its connectors need. */
export interface Provider {
  id: string;
  label: string;
  key: boolean;
  url: boolean;
  url_required: boolean;
  default_url: string | null;
  model: boolean; // models can be set
  default_model: string | null;
  voices: Record<string, string> | null; // TTS: default voice per language
  needs_voices: boolean;
}
export interface Catalog {
  providers: Record<ConnectorKind, Provider[]>;
}

export interface Connector extends ConnectorName {
  provider: string;
  url: string | null;
  has_key: boolean; // the key itself never comes back
  key_expires_on: string | null; // YYYY-MM-DD: when the key stops working, if known
}
/** api_key: empty or left out keeps the current key. url: "" clears it. */
export interface ConnectorChanges {
  name?: string;
  url?: string;
  models?: string[]; // allowed for agents; the first is the default
  voices?: string[]; // TTS: allowed for agents
  api_key?: string;
  key_expires_on?: string | null; // YYYY-MM-DD; null clears
  is_default?: boolean;
}

export const getCatalog = () => send<Catalog>("GET", "/admin/connectors/providers");
export const listConnectors = () => send<Connector[]>("GET", "/admin/connectors");
export const createConnector = (connector: ConnectorChanges & { kind: ConnectorKind; provider: string }) =>
  send<Connector>("POST", "/admin/connectors", connector);
export const changeConnector = (id: number, changes: ConnectorChanges) =>
  send<Connector>("PATCH", `/admin/connectors/${id}`, changes);
/** Which LLM connector and model summarise every conversation (null: the default LLM, its first model). */
export interface SummaryChoice {
  connector_id: number | null;
  model: string | null;
}
export const getSummaryChoice = () => send<SummaryChoice>("GET", "/admin/connectors/summary");
export const setSummaryChoice = (choice: SummaryChoice) => send<SummaryChoice>("PUT", "/admin/connectors/summary", choice);
export const deleteConnector = (id: number) => send<void>("DELETE", `/admin/connectors/${id}`);

// --- Usage (admins) ---------------------------------------------------------------

type Tokens = { input_tokens: number; output_tokens: number };

/** What was used. "summary": the LLM too, for the summaries after a conversation. */
export interface UsageTotals {
  llm: Tokens;
  summary: Tokens;
  stt_seconds: number; // audio listened to
  tts_characters: number; // text spoken
  call_seconds: number;
  messages: number; // typed by users in a chat
}

export type UsageDay = UsageTotals & { day: string }; // YYYY-MM-DD

/** user_id 0: not known (counted before usage was counted per user). name null: deleted since. */
export type UserUsage = UsageTotals & { user_id: number; name: string | null; email: string | null };

/** days: every day of the period, today last. users: the period's totals, per user. */
export const getUsage = (days: number) => send<{ days: UsageDay[]; users: UserUsage[] }>("GET", `/admin/usage?days=${days}`);

// --- App connectors (MCP) ---------------------------------------------------------

/** token/oauth: each user their own; shared: one login the admin sets, for everyone. */
export type AppAuth = "none" | "oauth" | "token" | "shared";
/** "mcp": your own MCP server; any other: a ready-made integration (backend app/integrations),
 * which describes itself (name, texts, category, icon): new ones need no change here. */
export type AppKind = string;
export type AppAccess = "read" | "write";

/** An app as a user sees it: whether they are connected with their own account. */
export interface MyApp {
  id: number;
  kind: AppKind;
  name: string;
  auth: AppAuth;
  access: AppAccess;
  confirm: boolean;
  connected: boolean;
  used: boolean; // an agent this user can talk to uses it
  expires_on: string | null; // own token: when it stops working (YYYY-MM-DD), if you said so
  token_url: string | null; // where to create your token (e.g. Trello)
  // How its kind shows (integrations; MCP: kind_name null, the frontend's own texts).
  kind_name: string | null;
  category: string;
  icon: string;
  token_is_url: boolean; // the user gives a link (ICS), not a token
  how_to?: string | null;
  placeholder?: string | null;
}
export const listMyApps = () => send<MyApp[]>("GET", "/api/apps");
/** OAuth: returns where the browser goes to log in; it comes back on /settings?app=… */
export const connectApp = (id: number) => send<{ url: string }>("POST", `/api/apps/${id}/connect`, {});
export const setAppToken = (id: number, token: string, expiresOn: string | null = null) =>
  send<void>("PUT", `/api/apps/${id}/token`, { token, expires_on: expiresOn });
export const disconnectApp = (id: number) => send<void>("DELETE", `/api/apps/${id}/login`);

/** Admins: an MCP server by URL, and what agents may do with it. */
export interface ManagedApp {
  id: number;
  kind: AppKind;
  name: string;
  url: string | null; // MCP only
  auth: AppAuth;
  access: AppAccess;
  confirm: boolean; // write: ask the user first
  client_id: string | null; // OAuth client; empty: registered automatically
  has_client_secret: boolean;
  has_admin_key: boolean;
  has_shared_token: boolean;
  key_expires_on: string | null; // YYYY-MM-DD: when its key, shared token or client secret stops working
}
export interface AppChanges {
  kind?: AppKind; // only when creating
  name?: string;
  admin_key?: string; // e.g. Trello's API key; empty keeps
  url?: string; // changing it (or auth) logs every user out of this app
  auth?: AppAuth;
  shared_token?: string; // auth shared: the token (ICS: the link); empty keeps
  access?: AppAccess;
  confirm?: boolean;
  client_id?: string; // "" clears
  client_secret?: string; // empty keeps
  key_expires_on?: string | null; // YYYY-MM-DD; null clears
}
/** A ready-made integration, as it describes itself (texts in the admin's language). */
export interface AppKindInfo {
  id: AppKind;
  name: string;
  description: string;
  category: string; // planning, dev, home, ...: its group in the catalogue
  icon: string; // a name from components/AppIcon.tsx
  can_write: boolean;
  admin_key: boolean;
  admin_url: boolean; // the admin sets the server's address (Home Assistant)
  token_is_url: boolean; // users give a link (ICS), not a token
  admin_key_hint: string | null;
  url_hint: string | null;
  tools: { name: string; read_only: boolean }[];
}
export const getAppKinds = () => send<AppKindInfo[]>("GET", "/admin/apps/kinds");
export const listApps = () => send<ManagedApp[]>("GET", "/admin/apps");
export const createApp = (app: AppChanges) => send<ManagedApp>("POST", "/admin/apps", app);
export const changeApp = (id: number, changes: AppChanges) => send<ManagedApp>("PATCH", `/admin/apps/${id}`, changes);
export const deleteApp = (id: number) => send<void>("DELETE", `/admin/apps/${id}`);

// --- Expiring keys and tokens ----------------------------------------------------------

/** A key or token that expires within a week, or has expired (for home).
 * connector: an AI connector, app: an app connector (both admins only), login: your own token. */
export interface Expiring {
  where: "connector" | "app" | "login";
  id: number;
  name: string;
  kind: string | null;
  expires_on: string; // YYYY-MM-DD
}
export const listExpiring = () => send<Expiring[]>("GET", "/api/expiring");
