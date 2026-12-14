import { RTVIEvent } from "@pipecat-ai/client-js";
import { create } from "zustand";

import { client } from "../lib/pipecat";
import { isProblem } from "../lib/problem";

export interface ChatItem {
  id: number;
  role: "user" | "agent" | "action"; // action: the agent used a tool or an app
  text: string; // action: the name, when the backend gives it
  done?: boolean; // action
  call?: string; // action: which call
}

interface Chat {
  mode: "call" | "chat"; // of the current session, or the last one
  items: ChatItem[];
  waiting: boolean; // for the agent's next words
  switching: boolean; // between calling and chatting, in the same conversation
  begin: (mode: "call" | "chat") => void;
  /** Goes on in the other mode; said: what was said in the call, to keep it on the page. */
  change: (mode: "call" | "chat", said: Pick<ChatItem, "role" | "text">[]) => void;
  send: (text: string) => Promise<void>;
}

let nextId = 0;

/** The chat with an agent: what is typed and the reply, as it is being written. Only in memory,
 * and outside the page: it survives navigation, like the session itself. */
export const useChat = create<Chat>()((set) => ({
  mode: "call",
  items: [],
  waiting: false,
  switching: false,
  begin: (mode) => set({ mode, items: [], waiting: false, switching: false }),
  change: (mode, said) =>
    set((s) => ({
      mode, waiting: false, switching: true,
      items: [...s.items, ...said.map((i) => ({ ...i, id: nextId++ }))],
    })),
  send: async (text) => {
    add({ role: "user", text });
    set({ waiting: true });
    try {
      await client.sendText(text);
    } catch (e) {
      set({ waiting: false });
      throw e;
    }
  },
}));

const chatting = () => useChat.getState().mode === "chat";
let writing: number | null = null; // the reply being written

function add(item: Omit<ChatItem, "id">): number {
  const id = nextId++;
  useChat.setState((s) => ({ items: [...s.items, { ...item, id }] }));
  return id;
}

client.on(RTVIEvent.BotLlmStarted, () => {
  writing = null;
});
client.on(RTVIEvent.BotLlmText, ({ text }) => {
  if (!chatting() || (writing === null && !text.trim())) return;
  if (writing === null) {
    writing = add({ role: "agent", text });
    useChat.setState({ waiting: false });
    return;
  }
  const id = writing;
  useChat.setState((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, text: i.text + text } : i)) }));
});
client.on(RTVIEvent.LLMFunctionCallInProgress, (call) => {
  if (!chatting()) return;
  writing = null;
  add({ role: "action", text: call.function_name ?? "", call: call.tool_call_id });
  useChat.setState({ waiting: true });
});
client.on(RTVIEvent.LLMFunctionCallStopped, (call) => {
  useChat.setState((s) => ({ items: s.items.map((i) => (i.call === call.tool_call_id ? { ...i, done: true } : i)) }));
});
client.on(RTVIEvent.ServerMessage, (data: unknown) => {
  if (isProblem(data)) useChat.setState({ waiting: false });
});
client.on(RTVIEvent.Disconnected, () => useChat.setState({ waiting: false }));
client.on(RTVIEvent.BotReady, () => useChat.setState({ switching: false }));
