import { RTVIEvent } from "@pipecat-ai/client-js";
import { create } from "zustand";

import { client } from "../lib/pipecat";
import { isProblem } from "../lib/problem";

export interface ChatItem {
  id: number;
  // action: the agent used a tool or an app; call: a phone call took place here;
  // new: the agent no longer knows the messages above (a new conversation)
  role: "user" | "agent" | "action" | "call" | "new";
  text: string; // action: the name, when the backend gives it
  at: number; // when, in ms
  done?: boolean; // action
  call?: string; // action: which call
  status?: "sending" | "sent" | "read" | "failed"; // user: sent, the agent answered, or not sent
  seconds?: number | null; // call: how long; null: still going on
}

export interface Session {
  agentId: number;
  mode: "call" | "chat";
}

interface Chat {
  chats: Record<number, ChatItem[]>; // per agent, like the chats on a phone
  session: Session | null; // the one that runs, or ran last
  waiting: boolean; // for the agent's next words
  switching: boolean; // to another session: the old one closes, the new one connects
  /** A session with this agent starts. */
  start: (session: Session) => void;
  /** What was said in a call, after it ended: into the chat, as messages. */
  keep: (agentId: number, said: Pick<ChatItem, "role" | "text" | "at">[]) => void;
  /** Your message, before it is sent; returns its id. */
  write: (agentId: number, text: string) => number;
  sent: (id: number) => void;
  /** Not sent after all: it stays, marked, to try again. */
  failed: (id: number) => void;
  /** Trying a message that wasn't sent again. */
  retry: (id: number) => void;
}

let nextId = 0;

/** The chats with the agents: what is typed and the replies, as they are written. Only in memory
 * (a page reload forgets them, nothing is stored), outside the page: they survive navigation. */
export const useChat = create<Chat>()((set) => ({
  chats: {},
  session: null,
  waiting: false,
  switching: false,
  start: (session) => {
    endCall();
    since = Date.now();
    set({ session, waiting: false, switching: true });
  },
  keep: (agentId, said) => {
    for (const item of said) add(agentId, item);
  },
  write: (agentId, text) => {
    const id = add(agentId, { role: "user", text, status: "sending" });
    set({ waiting: true });
    return id;
  },
  sent: (id) => change(id, (i) => (i.status === "sending" ? { ...i, status: "sent" } : i)),
  failed: (id) => {
    set({ waiting: false });
    change(id, (i) => ({ ...i, status: "failed" }));
  },
  retry: (id) => {
    set({ waiting: true });
    change(id, (i) => ({ ...i, status: "sending", at: Date.now() }));
  },
}));

const current = () => useChat.getState().session;
const chatting = () => current()?.mode === "chat";
let writing: number | null = null; // the reply being written
let since = 0; // when the current session started

function add(agentId: number, item: Omit<ChatItem, "id" | "at"> & { at?: number }): number {
  const id = nextId++;
  useChat.setState((s) => ({ chats: { ...s.chats, [agentId]: [...(s.chats[agentId] ?? []), { at: Date.now(), ...item, id }] } }));
  return id;
}

function change(id: number, update: (item: ChatItem) => ChatItem) {
  useChat.setState((s) => ({
    chats: Object.fromEntries(Object.entries(s.chats).map(([agent, items]) => [agent, items.map((i) => (i.id === id ? update(i) : i))])),
  }));
}

// The call going on now: where it is in the chat, and since when.
let call: { id: number; since: number } | null = null;

/** The call ended (hung up, dropped, or on to the chat): how long it took. */
function endCall() {
  if (!call) return;
  const { id, since } = call;
  call = null;
  change(id, (i) => ({ ...i, seconds: Math.round((Date.now() - since) / 1000) }));
}

/** When the call was answered; null: no call. */
export const callStartedAt = () => call?.since ?? null;

/** Resolves when the agent is there to answer: at once if it is. */
export function whenReady(timeout = 20_000): Promise<void> {
  if (client.state === "ready" && !useChat.getState().switching) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = (ok: boolean) => {
      window.clearTimeout(timer);
      client.off(RTVIEvent.BotReady, onReady);
      client.off(RTVIEvent.Disconnected, onGone);
      if (ok) resolve();
      else reject(new Error("The agent didn't answer"));
    };
    const onReady = () => done(true);
    const onGone = () => done(false);
    const timer = window.setTimeout(() => done(false), timeout);
    client.on(RTVIEvent.BotReady, onReady);
    client.on(RTVIEvent.Disconnected, onGone);
  });
}

client.on(RTVIEvent.BotLlmStarted, () => {
  writing = null;
});
client.on(RTVIEvent.BotLlmText, ({ text }) => {
  const session = current();
  if (!session || !chatting() || (writing === null && !text.trim())) return;
  if (writing === null) {
    writing = add(session.agentId, { role: "agent", text });
    // The agent answers: it has read what you sent.
    useChat.setState((s) => ({
      waiting: false,
      chats: {
        ...s.chats,
        [session.agentId]: s.chats[session.agentId].map((i) => (i.role === "user" && i.status !== "read" ? { ...i, status: "read" } : i)),
      },
    }));
    return;
  }
  change(writing, (i) => ({ ...i, text: i.text + text }));
});
client.on(RTVIEvent.LLMFunctionCallInProgress, (fn) => {
  const session = current();
  if (!session || !chatting()) return;
  writing = null;
  add(session.agentId, { role: "action", text: fn.function_name ?? "", call: fn.tool_call_id });
  useChat.setState({ waiting: true });
});
client.on(RTVIEvent.LLMFunctionCallStopped, (fn) => {
  const session = current();
  const item = session && useChat.getState().chats[session.agentId]?.find((i) => i.call === fn.tool_call_id);
  if (item) change(item.id, (i) => ({ ...i, done: true }));
});
client.on(RTVIEvent.ServerMessage, (data: unknown) => {
  if (isProblem(data)) useChat.setState({ waiting: false });
  // The backend no longer had the earlier conversation with this agent (more than 10 minutes ago):
  // a line in the chat, between the older messages and those of this session.
  const session = current();
  if (!session || !isSession(data) || data.continued) return;
  const items = useChat.getState().chats[session.agentId] ?? [];
  const before = items.filter((i) => i.at < since);
  if (before.length === 0 || before.at(-1)?.role === "new") return;
  useChat.setState((s) => ({
    chats: {
      ...s.chats,
      [session.agentId]: [...before, { id: nextId++, role: "new", text: "", at: since }, ...items.filter((i) => i.at >= since)],
    },
  }));
});
client.on(RTVIEvent.Disconnected, () => {
  endCall();
  useChat.setState({ waiting: false });
});
client.on(RTVIEvent.BotReady, () => {
  useChat.setState({ switching: false });
  const session = current();
  if (session?.mode === "call") call = { id: add(session.agentId, { role: "call", text: "", seconds: null }), since: Date.now() };
});

function isSession(data: unknown): data is { type: "session"; continued: boolean } {
  return typeof data === "object" && data !== null && (data as { type?: unknown }).type === "session";
}
