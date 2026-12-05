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
}
/** api_key: empty or left out keeps the current key. url: "" clears it. */
export interface ConnectorChanges {
  name?: string;
  url?: string;
  models?: string[]; // allowed for agents; the first is the default
  voices?: string[]; // TTS: allowed for agents
  api_key?: string;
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
