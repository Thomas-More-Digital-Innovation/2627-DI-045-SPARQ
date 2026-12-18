import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { RTVIEvent } from "@pipecat-ai/client-js";
import {
  usePipecatClientMicControl,
  usePipecatClientTransportState,
  usePipecatConversation,
  useRTVIClientEvent,
  type BotOutputText,
  type ConversationMessage,
} from "@pipecat-ai/client-react";
import { Link, useLoaderData, useNavigate } from "react-router";

import { AgentAvatar } from "../components/AgentAvatar";
import { Markdown } from "../components/Markdown";
import { daysLeft, useExpiryText } from "../components/Expiry";
import { SearchInput } from "../components/SearchInput";
import { SparqMark } from "../components/SparqMark";
import { iconButton, primaryButton } from "../components/ui";
import { useLanguage, useT } from "../i18n";
import { CONNECTOR_KINDS, fetchMe, listConnectorNames, listExpiring, type Agent, type Expiring } from "../lib/api";
import { client, connect } from "../lib/pipecat";
import { isProblem, problemText } from "../lib/problem";
import { matches } from "../lib/search";
import { hangUpTone, ring } from "../lib/tones";
import { useAgentChoice } from "../stores/agent";
import { useAuth } from "../stores/auth";
import { callStartedAt, useChat, whenReady, type ChatItem, type Session } from "../stores/chat";

type Turn = "idle" | "user" | "thinking" | "bot";

/** Like a chat app: all agents on the left, the chat with the one you clicked on the right.
 * A chat connects when you send a message or call; calls take the whole screen. */
export function Talk() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const state = usePipecatClientTransportState();
  const { messages } = usePipecatConversation();
  const voice = useVoice();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const agents = useLoaderData<Agent[]>(); // the agents this user may talk to
  const { agentId, choose } = useAgentChoice();
  const { chats, session, waiting, switching, start, keep, write, sent, failed, retry } = useChat();
  // The open chat: the chosen agent, else the first (a removed or no longer shared one is not kept).
  const open = agents.find((a) => a.id === agentId) ?? agents[0] ?? null;
  const sessionAgent = agents.find((a) => a.id === session?.agentId) ?? null;

  const idle = !switching && (state === "disconnected" || state === "error");
  const ready = state === "ready" && !switching;
  const here = !!open && session?.agentId === open.id && !idle; // the open chat is connected (or connecting)
  const calling = session?.mode === "call" && !idle && sessionAgent;
  const said = session?.mode === "call" && !switching ? messages.filter((m) => m.role !== "system") : [];

  // What is said in a call goes into the chat, as messages, when the call ends.
  const live = useRef<Session | null>(null);
  const callSaid = useRef<ConversationMessage[]>([]);
  useRTVIClientEvent(RTVIEvent.BotReady, () => {
    live.current = useChat.getState().session;
    callSaid.current = [];
  });
  useEffect(() => {
    if (live.current?.mode === "call" && state === "ready") callSaid.current = messages.filter((m) => m.role !== "system");
  }, [messages, state]);
  useRTVIClientEvent(RTVIEvent.Disconnected, () => {
    const ended = live.current;
    live.current = null;
    if (ended?.mode === "call") keep(ended.agentId, callSaid.current.flatMap(spoken));
    callSaid.current = [];
  });

  // A dropped connection is reported here too, not only a failed start.
  useRTVIClientEvent(RTVIEvent.Error, () => setError(t.talk.dropped));
  // An AI service that fails (a limit, a key, not running): which one, and what to do about it.
  useRTVIClientEvent(RTVIEvent.ServerMessage, (data: unknown) => {
    if (isProblem(data)) setError(problemText(t.talk.problems, data));
  });
  // It works again.
  useRTVIClientEvent(RTVIEvent.BotStartedSpeaking, () => setError(null));

  /** A session with this agent; the one that runs (another agent, or a call) closes. The agent
   * goes on with the conversation if it was less than 10 minutes ago (the backend decides). */
  async function connectTo(agent: Agent, mode: "call" | "chat") {
    setError(null);
    if (!idle) await client.disconnect().catch(() => undefined);
    start({ agentId: agent.id, mode });
    try {
      await connect(agent.id, mode, true);
    } catch (e) {
      useChat.setState({ switching: false });
      await explain(mode);
      throw e;
    }
  }

  /** Why it couldn't start: no AI set up, an expired key, or just try again. */
  async function explain(mode: "call" | "chat") {
    // The session may have expired since this page loaded.
    if (!(await fetchMe())) return navigate("/login");
    const [names, expiring] = await Promise.all([listConnectorNames().catch(() => []), listExpiring().catch(() => [])]);
    const kinds = new Set(names.map((c) => c.kind));
    const expired = expiring.find((i) => i.where === "connector" && daysLeft(i.expires_on) < 0);
    setError(!(mode === "chat" ? (["llm"] as const) : CONNECTOR_KINDS).every((k) => kinds.has(k)) ? t.talk.noAi
      : expired ? t.talk.keyExpired.replace("{name}", expired.name) : t.talk.noConnect);
  }

  /** Shown at once with a clock; sent when the agent is there. Not sent: marked, to try again.
   * again: the id of a message that wasn't sent. */
  async function send(agent: Agent, text: string, again?: number) {
    let id = again ?? 0;
    if (again === undefined) id = write(agent.id, text);
    else retry(again);
    try {
      if (!(here && session?.mode === "chat")) await connectTo(agent, "chat");
      await whenReady();
      await client.sendText(text);
      sent(id);
    } catch {
      failed(id);
      setError((current) => current ?? t.talk.notSent);
    }
  }

  function call(agent: Agent) {
    connectTo(agent, "call").catch(() => undefined); // explain() says what went wrong
  }

  if (!open) {
    return (
      <div className="mx-auto w-full max-w-2xl flex-1 px-5">
        <ExpiryNotice />
        <NoAgents />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 md:border-x md:border-line">
      <AgentList agents={agents} chats={chats} open={open.id} session={idle ? null : session} waiting={waiting}
        onOpen={(a) => { choose(a.id); setError(null); }} />
      {/* The open chat, on a soft pattern. */}
      <section className="flex min-w-0 flex-1 flex-col bg-canvas bg-[radial-gradient(rgb(107_99_181/0.08)_1px,transparent_1px)] bg-size-[18px_18px]">
        <ChatHeader agent={open} connecting={here && !ready} live={here && ready && session?.mode === "chat"}
          typing={here && waiting && session?.mode === "chat"} disabled={switching} onCall={() => call(open)} />
        <div className="flex-1 px-3 pb-4 sm:px-6">
          <ExpiryNotice />
          {(chats[open.id] ?? []).length === 0 && !(here && waiting)
            ? <EmptyChat agent={open} name={user?.first_name ?? ""} />
            : <ChatMessages items={chats[open.id] ?? []} waiting={here && waiting && session?.mode === "chat"} agent={open}
                onRetry={(item) => void send(open, item.text, item.id)} />}
        </div>
        {/* Above the tab bar on phones; right above the keyboard while you type (the tab bar hides then). */}
        <div data-composer className="sticky bottom-[calc(3.75rem+max(0.5rem,env(safe-area-inset-bottom)))] flex flex-col items-center gap-2 px-3 pt-2 pb-3 focus-within:bottom-0 focus-within:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 md:bottom-0">
          {error && (
            <p role="alert" className="rounded-2xl bg-white px-4 py-2.5 text-center text-sm text-flame shadow-sm ring-1 ring-flame/30 ring-inset">
              {error}
            </p>
          )}
          {/* key: a draft belongs to its own chat */}
          <Composer key={open.id} agent={open} disabled={!!calling} onSend={(text) => send(open, text)} />
        </div>
      </section>
      {calling && (
        <CallScreen agent={sessionAgent} state={state} switching={switching} voice={voice} error={error} said={said}
          onChat={() => { choose(sessionAgent.id); connectTo(sessionAgent, "chat").catch(() => undefined); }}
          onStop={() => client.disconnect()} />
      )}
    </div>
  );
}

/** Keys and tokens that expire within a week (or have expired): where to replace them.
 * Admins also see the AI and app connectors; everyone their own app tokens. */
function ExpiryNotice() {
  const t = useT().expiry;
  const text = useExpiryText();
  const [items, setItems] = useState<Expiring[]>([]);
  useEffect(() => {
    listExpiring().then(setItems, () => setItems([])); // only a notice: a failure shows nothing
  }, []);
  if (items.length === 0) return null;

  const expired = items.some((i) => daysLeft(i.expires_on) < 0);
  const to = { connector: "/manage/connectors", app: "/manage/apps", login: "/settings" } as const;
  return (
    <section role="status" className={`mt-6 rounded-2xl px-5 py-4 ring-1 ring-inset ${
      expired ? "bg-flame/10 ring-flame/30" : "bg-ember-soft ring-ember/30"}`}>
      <h2 className={`text-sm font-semibold ${expired ? "text-flame" : "text-ember-deep"}`}>{t.noticeTitle}</h2>
      <p className="mt-0.5 text-sm text-muted">{t.noticeBody}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {items.map((item) => (
          <li key={`${item.where}-${item.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{item.name}</span>
              <span className="text-muted"> · {t.where[item.where]} · </span>
              <span className={daysLeft(item.expires_on) < 0 ? "font-medium text-flame" : "text-ember-deep"}>
                {text(item.expires_on)}
              </span>
            </span>
            <Link to={to[item.where]} className="font-medium text-ink underline underline-offset-2 hover:no-underline">
              {t.replace}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NoAgents() {
  const t = useT().talk;
  return (
    <section className="flex flex-col items-center pt-[14vh] text-center">
      <SparqMark className="mb-10 w-20" />
      <h1 className="text-3xl font-semibold tracking-tight text-balance">{t.noAgents}</h1>
      <p className="mt-3 mb-8 text-muted">{t.noAgentsBody}</p>
      <Link to="/agents" className={primaryButton}>
        + {t.createAgent}
      </Link>
    </section>
  );
}

/** All agents, always on the left: with the last message and its time, like a chat app. The ones
 * you talked to last on top. On phones a narrow column of photos. */
function AgentList(props: {
  agents: Agent[];
  chats: Record<number, ChatItem[]>;
  open: number;
  session: Session | null; // the one that runs
  waiting: boolean;
  onOpen: (agent: Agent) => void;
}) {
  const t = useT().talk;
  const clock = useClock();
  const [query, setQuery] = useState("");
  const { recent } = useAgentChoice();
  const last = (a: Agent) => (props.chats[a.id] ?? []).filter((i) => i.role !== "action" && i.role !== "new").at(-1);
  const shown = [...props.agents]
    .sort((a, b) => (last(b)?.at ?? 0) - (last(a)?.at ?? 0) || rank(recent, a.id) - rank(recent, b.id))
    .filter((a) => matches(query, a.name, a.role ?? "", a.shared_by ?? ""));

  return (
    // Under the site header (65px, 73px from sm), above the tab bar on phones.
    <nav aria-label={t.chats}
      className="sticky top-[65px] flex h-[calc(100dvh-65px-4.25rem)] w-[4.5rem] [body:has([data-composer]:focus-within)_&]:h-[calc(100dvh-65px)] shrink-0 flex-col border-r border-line bg-white sm:top-[73px] md:h-[calc(100dvh-73px)] md:w-80 lg:w-96">
      <div className="hidden px-4 pt-4 pb-2 md:block">
        <h2 className="text-xl font-semibold">{t.chats}</h2>
        {props.agents.length > 6 && <div className="mt-3"><SearchInput value={query} onChange={setQuery} label={t.searchAgents} /></div>}
      </div>
      <ul className="flex-1 overflow-y-auto py-2 md:px-2 md:py-1 [scrollbar-width:thin]">
        {shown.map((a) => {
          const item = last(a);
          const live = props.session?.agentId === a.id;
          const typing = live && props.waiting && props.session?.mode === "chat";
          return (
            <li key={a.id}>
              <button onClick={() => props.onOpen(a)} aria-current={a.id === props.open} title={a.name}
                className="group flex w-full flex-col items-center gap-1 px-1 py-2 text-center transition hover:bg-field focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-lavender aria-[current=true]:bg-lavender-soft md:flex-row md:gap-3 md:rounded-xl md:px-3 md:py-2.5 md:text-left">
                <span className="relative">
                  <AgentAvatar agent={a} className="size-11 text-base md:size-12 md:text-lg" />
                  {live && <span className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-white bg-teal" />}
                </span>
                <span className="w-full truncate text-[0.7rem] md:hidden">{a.name}</span>
                <span className="hidden min-w-0 flex-1 md:block">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-semibold">{a.name}</span>
                    {item && <span className="shrink-0 text-xs text-muted">{clock(item.at)}</span>}
                  </span>
                  <span className={`flex items-center gap-1 truncate text-sm ${typing ? "text-teal-deep" : "text-muted"}`}>
                    {typing ? t.typing : item ? <Preview item={item} /> : a.role || (a.shared_by && t.from.replace("{name}", a.shared_by)) || t.tapToChat}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="hidden px-4 py-6 text-center text-sm text-muted md:block">{t.noMatch}</li>}
      </ul>
    </nav>
  );
}

/** The last message of a chat, in one line. */
function Preview({ item }: { item: ChatItem }) {
  const t = useT().talk;
  if (item.role === "call") {
    return <><PhoneIcon small /> {t.voiceCall}{item.seconds ? ` · ${duration(item.seconds)}` : ""}</>;
  }
  // No markdown in one line.
  const line = item.text.replace(/[*_#`>]+/g, "").replace(/\s+/g, " ").trim();
  return (
    <>
      {item.role === "user" && item.status === "failed" && <span className="font-medium text-flame">!</span>}
      {item.role === "user" && (item.status === "sent" || item.status === "read") && (
        <span className={item.status === "read" ? "text-lavender-deep" : ""}><ChecksIcon double={item.status === "read"} /></span>
      )}
      <span className="truncate">{line}</span>
    </>
  );
}

/** Position in the order; not in it: after all that are. */
function rank(order: number[], id: number) {
  const i = order.indexOf(id);
  return i === -1 ? order.length : i;
}

/** Who the chat is with: online or typing while connected, else their role. Call on the right. */
function ChatHeader(props: {
  agent: Agent; connecting: boolean; live: boolean; typing: boolean; disabled: boolean; onCall: () => void;
}) {
  const t = useT().talk;
  const { agent } = props;
  const status = props.connecting ? t.status.connecting : props.typing ? t.typing : props.live ? t.online
    : [agent.role, agent.shared_by && t.from.replace("{name}", agent.shared_by)].filter(Boolean).join(" · ");
  return (
    <header className="sticky top-[65px] z-10 flex items-center gap-3 border-b border-line bg-white/90 px-4 py-2.5 backdrop-blur-md sm:top-[73px] sm:px-6">
      <AgentAvatar agent={agent} className="size-10 text-sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate leading-tight font-semibold">{agent.name}</p>
        <p aria-live="polite" className={`truncate text-sm ${props.typing || props.live ? "text-teal-deep" : "text-muted"}`}>
          {status || " "}
        </p>
      </div>
      <button onClick={props.onCall} disabled={props.disabled} title={t.call}
        aria-label={t.callName.replace("{name}", agent.name)}
        className={`${iconButton} size-11 text-teal-deep hover:bg-teal-soft`}>
        <PhoneIcon />
      </button>
    </header>
  );
}

/** A chat without messages yet: who it is, and that nothing is stored. */
function EmptyChat({ agent, name }: { agent: Agent; name: string }) {
  const t = useT().talk;
  return (
    <div className="flex flex-col items-center pt-[8vh] text-center">
      <AgentAvatar agent={agent} className="size-24 text-3xl shadow-[0_20px_60px_-20px_rgb(29_27_34/0.35)]" />
      <h1 className="mt-5 text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
        {greeting(t.greeting)}{name && `, ${name}`}.
      </h1>
      <p className="mt-2 text-muted">{t.emptyChat.replace("{name}", agent.name)}</p>
      <p className="mt-8 max-w-sm rounded-xl bg-ember-soft px-4 py-2.5 text-xs text-ember-deep">{t.notStored}</p>
    </div>
  );
}

/** What was said in a call, as plain text: kept on the page after switching to the chat. */
function spoken(m: ConversationMessage): Pick<ChatItem, "role" | "text" | "at">[] {
  if (m.role !== "user" && m.role !== "assistant") return [];
  const words = plain(m);
  return words ? [{ role: m.role === "user" ? "user" : "agent", text: words, at: new Date(m.createdAt).getTime() }] : [];
}

function plain(m: ConversationMessage): string {
  return m.parts.map((p) => text(p.text)).filter((p) => typeof p === "string").join(" ").trim();
}

function useClock() {
  const language = useLanguage((s) => s.language);
  return (at: number) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });
}

/** 75 -> "1:15" */
function duration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const h = Math.floor(m / 60);
  const ss = String(seconds % 60).padStart(2, "0");
  return h ? `${h}:${String(m % 60).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** The chat: bubbles with the time, ticks on yours, calls and what the agent looked up in between. */
function ChatMessages({ items, waiting, agent, onRetry }: {
  items: ChatItem[]; waiting: boolean; agent: Agent; onRetry: (item: ChatItem) => void;
}) {
  const t = useT().talk;
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: scrollIntoView may return a Promise, and an effect must return nothing.
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [items, waiting]);

  return (
    <ol className="flex flex-col gap-1.5 pt-4" aria-live="polite">
      <li className="mb-2 self-center"><Chip>{t.today}</Chip></li>
      {items.map((item, i) => {
        if (item.role === "action") return <Action key={item.id} name={item.text} done={!!item.done} />;
        if (item.role === "call") return <CallRecord key={item.id} at={item.at} seconds={item.seconds ?? null} />;
        if (item.role === "new") {
          return <li key={item.id} className="my-2 self-center"><Chip>{t.newConversation.replace("{name}", agent.name)}</Chip></li>;
        }
        const first = items[i - 1]?.role !== item.role; // the first of a row gets the sharper corner
        return (
          <Bubble key={item.id} mine={item.role === "user"} first={first} at={item.at} status={item.status}
            onRetry={() => onRetry(item)}>
            {item.role === "user" ? <span className="whitespace-pre-wrap">{item.text}</span> : <Markdown>{item.text}</Markdown>}
          </Bubble>
        );
      })}
      {waiting && (
        <li className="mt-1.5 self-start rounded-2xl rounded-tl-md bg-white px-4 py-3.5 shadow-sm" aria-label={t.thinking.replace("{name}", agent.name)}>
          <Dots />
        </li>
      )}
      <div ref={end} />
    </ol>
  );
}

/** A message: yours on the right, the agent's on the left; the first of a row with a sharper corner. */
function Bubble({ mine, first, at, status, onRetry, children }: {
  mine: boolean; first: boolean; at: number; status?: ChatItem["status"]; onRetry?: () => void; children: ReactNode;
}) {
  const t = useT().talk;
  const clock = useClock();
  return (
    <li className={`max-w-[85%] rounded-2xl px-3 pt-1.5 pb-1 leading-relaxed break-words shadow-sm sm:max-w-[75%] ${first ? "mt-2" : ""} ${
      mine ? `self-end bg-[#e7e3fa] ${first ? "rounded-tr-md" : ""}` : `self-start bg-white ${first ? "rounded-tl-md" : ""}`}`}>
      {children}
      {/* The time (and ticks) at the bottom right, on the last line when it fits. */}
      <span className="float-right mt-1.5 ml-3 flex translate-y-0.5 items-center gap-1 text-[0.7rem] leading-none text-muted">
        {clock(at)}
        {status === "sending" && <span role="img" aria-label={t.sending}><ClockIcon /></span>}
        {status === "sent" && <span role="img" aria-label={t.sent}><ChecksIcon double={false} /></span>}
        {status === "read" && <span role="img" aria-label={t.read} className="text-lavender-deep"><ChecksIcon double /></span>}
        {status === "failed" && (
          <button onClick={onRetry} className="flex items-center gap-1 rounded-full font-medium text-flame hover:underline focus-visible:outline-2 focus-visible:outline-lavender">
            <span aria-hidden className="flex size-3.5 items-center justify-center rounded-full bg-flame text-[0.6rem] font-bold text-white">!</span>
            {t.retry}
          </button>
        )}
      </span>
    </li>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/90 px-3 py-1 text-xs text-muted shadow-sm">{children}</span>;
}

/** The agent looked something up or did something, in the middle of the chat. */
function Action({ name, done }: { name: string; done: boolean }) {
  const t = useT().talk;
  return (
    <li className="my-1 self-center">
      <Chip>
        <span className={`size-1.5 rounded-full bg-teal ${done ? "" : "motion-safe:animate-breathe"}`} />
        {done ? t.lookedUp : t.lookingUp}
        {name && `: ${t.actions[name] ?? name.replaceAll("_", " ")}`}
      </Chip>
    </li>
  );
}

/** A call in the chat: how long, and when. */
function CallRecord({ at, seconds }: { at: number; seconds: number | null }) {
  const t = useT().talk;
  const clock = useClock();
  return (
    <li className="my-2 self-center">
      <Chip>
        <PhoneIcon small />
        <span className="font-medium text-ink">{t.voiceCall}</span>
        · {seconds === null ? t.callOngoing : duration(seconds)} · {clock(at)}
      </Chip>
    </li>
  );
}

const MAX_MESSAGE = 4000; // characters

/** Where you type: Enter sends, Shift+Enter starts a new line. Always there, like in a chat app:
 * the first message connects. */
function Composer(props: { agent: Agent; disabled: boolean; onSend: (text: string) => Promise<void> }) {
  const t = useT().talk;
  const [text, setText] = useState("");
  const sendable = !props.disabled && text.trim() !== "";

  function submit() {
    if (!sendable) return;
    void props.onSend(text.trim()); // not sent: the message says so, to try again
    setText("");
  }

  return (
    <form className="flex w-full items-end gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <textarea
        autoFocus
        rows={1}
        maxLength={MAX_MESSAGE}
        value={text}
        aria-label={t.message.replace("{name}", props.agent.name)}
        placeholder={t.typeMessage}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // isComposing: Enter that confirms a character (Japanese, accents) doesn't send.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        className="field-sizing-content max-h-40 min-h-12 flex-1 resize-none rounded-3xl bg-white px-5 py-3 leading-relaxed shadow-[0_8px_30px_-12px_rgb(29_27_34/0.25)] placeholder:text-muted focus:outline-2 focus:outline-lavender"
      />
      <button type="submit" disabled={!sendable} aria-label={t.send}
        className="flex size-12 shrink-0 items-center justify-center rounded-full bg-lavender-deep text-white shadow-md transition hover:bg-lavender-deep/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender disabled:opacity-40">
        <SendIcon />
      </button>
    </form>
  );
}

const CAPTIONS = "sparq-captions"; // remembered in this browser

/** The call, over the whole screen like on a phone: ringing, then the time; rings around the photo
 * move with the agent's voice. Captions, mute, on to the chat, and hang up. */
function CallScreen(props: {
  agent: Agent; state: string; switching: boolean; voice: ReturnType<typeof useVoice>; error: string | null;
  said: ConversationMessage[]; onChat: () => void; onStop: () => void;
}) {
  const t = useT().talk;
  const { agent, voice } = props;
  const { enableMic, isMicEnabled } = usePipecatClientMicControl();
  const answered = props.state === "ready" && !props.switching;
  const [captions, setCaptions] = useState(() => localStorage.getItem(CAPTIONS) === "on");
  const [now, setNow] = useState(() => Date.now());
  const hangUp = useRef<HTMLButtonElement>(null);

  useEffect(() => hangUp.current?.focus(), []);
  // Ringing until the agent answers.
  useEffect(() => (answered ? undefined : ring()), [answered]);
  // The time of the call, every second.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const since = callStartedAt();
  const status = !answered ? t.calling : since ? duration(Math.max(0, Math.round((now - since) / 1000))) : t.status.connecting;
  const last = [...props.said].reverse().find((m) => (m.role === "user" || m.role === "assistant") && plain(m));
  const level = Math.min(1, voice.botLevel * 4); // the agent's voice: bigger rings

  function toggleCaptions() {
    localStorage.setItem(CAPTIONS, captions ? "off" : "on");
    setCaptions(!captions);
  }

  return (
    <div role="dialog" aria-modal aria-label={t.callWith.replace("{name}", agent.name)}
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#1d1b22] text-white">
      {/* The photo, big and blurred, behind it all. */}
      {agent.photo_url && <img src={agent.photo_url} alt="" className="absolute inset-0 size-full scale-125 object-cover opacity-30 blur-3xl" />}
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/60" />

      <div className="relative flex flex-1 flex-col items-center px-6 pt-[max(3rem,env(safe-area-inset-top))] text-center">
        <p className="flex items-center gap-1.5 text-sm text-white/70"><PhoneIcon small /> {t.voiceCall}</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">{agent.name}</h1>
        <p aria-live="polite" className="mt-1 text-lg text-white/80 tabular-nums">{status}</p>

        <div className="relative my-auto flex items-center justify-center py-10">
          {/* Rings: slowly while ringing, with the voice once answered. */}
          {[1.35, 1.7].map((size, i) => (
            <span key={size} aria-hidden
              className={`absolute size-40 rounded-full bg-white/10 transition-transform duration-150 ${answered ? "" : "motion-safe:animate-ping"}`}
              style={answered ? { transform: `scale(${1 + (size - 1) * level})`, opacity: 0.9 - i * 0.3 } : { animationDuration: `${2 + i}s` }} />
          ))}
          <AgentAvatar agent={agent}
            className={`relative size-40 text-6xl text-ink ring-4 ring-white/15 ${answered && voice.turn === "thinking" ? "motion-safe:animate-pulse" : ""}`} />
        </div>

        {captions && last && (
          <p className="mb-4 line-clamp-3 max-w-md text-balance text-white/85">
            <span className="text-white/55">{last.role === "user" ? t.you : agent.name}: </span>{plain(last)}
          </p>
        )}
        {!isMicEnabled && answered && <p className="mb-3 rounded-full bg-white/15 px-3 py-1 text-sm">{t.micMuted}</p>}
        {props.error && <p role="alert" className="mb-3 max-w-md rounded-2xl bg-flame/90 px-4 py-2.5 text-sm">{props.error}</p>}
      </div>

      <div className="relative flex justify-center gap-5 px-6 pt-4 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:gap-8">
        <RoundButton label={t.captions} pressed={captions} onClick={toggleCaptions}><CaptionsIcon /></RoundButton>
        <RoundButton label={isMicEnabled ? t.mute : t.unmute} pressed={!isMicEnabled} disabled={!answered}
          onClick={() => enableMic(!isMicEnabled)}>
          {isMicEnabled ? <MicIcon /> : <MicOffIcon />}
        </RoundButton>
        <RoundButton label={t.chat} disabled={!answered} onClick={props.onChat}><ChatIcon /></RoundButton>
        <RoundButton label={t.hangUp} danger buttonRef={hangUp} onClick={() => { hangUpTone(); props.onStop(); }}>
          <HangUpIcon />
        </RoundButton>
      </div>
    </div>
  );
}

function RoundButton({ label, onClick, children, pressed, disabled, danger, buttonRef }: {
  label: string; onClick: () => void; children: ReactNode; pressed?: boolean; disabled?: boolean; danger?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <div className="flex w-16 flex-col items-center gap-2">
      <button ref={buttonRef} onClick={onClick} disabled={disabled} aria-pressed={pressed} aria-label={label}
        className={`flex size-16 items-center justify-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white disabled:opacity-40 ${
          danger ? "bg-[#e5484d] hover:bg-[#d93d42]" : pressed ? "bg-white text-ink" : "bg-white/15 hover:bg-white/25"}`}>
        {children}
      </button>
      <span aria-hidden className="text-xs text-white/80">{label}</span>
    </div>
  );
}

/** Whose turn it is, and how loud the agent speaks. */
function useVoice() {
  const [turn, setTurn] = useState<Turn>("idle");
  const [botLevel, setBotLevel] = useState(0);

  useRTVIClientEvent(RTVIEvent.UserStartedSpeaking, () => setTurn("user"));
  useRTVIClientEvent(RTVIEvent.UserStoppedSpeaking, () => setTurn("thinking"));
  useRTVIClientEvent(RTVIEvent.BotStartedSpeaking, () => setTurn("bot"));
  useRTVIClientEvent(RTVIEvent.BotStoppedSpeaking, () => { setTurn("idle"); setBotLevel(0); });
  useRTVIClientEvent(RTVIEvent.Disconnected, () => setTurn("idle"));
  // No answer is coming: don't keep "thinking".
  useRTVIClientEvent(RTVIEvent.ServerMessage, (data: unknown) => {
    if (isProblem(data)) setTurn("idle");
  });
  useRTVIClientEvent(RTVIEvent.ClientBotAudioLevel, (level) => setBotLevel(level));

  return { turn, botLevel };
}

/** Night, morning, afternoon or evening: one greeting per 6 hours. */
function greeting(greetings: string[]): string {
  return greetings[Math.floor(new Date().getHours() / 6)];
}

function text(t: ReactNode | BotOutputText): ReactNode {
  return t && typeof t === "object" && "spoken" in t ? t.spoken + t.unspoken : t;
}

function Dots() {
  return (
    <span className="flex gap-1">
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="size-1.5 rounded-full bg-muted motion-safe:animate-breathe"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}

const icon = { viewBox: "0 0 24 24", className: "size-5", fill: "none", stroke: "currentColor",
  strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };

function PhoneIcon({ small = false }: { small?: boolean }) {
  return (
    <svg {...icon} className={small ? "size-3.5" : "size-5"}>
      <path d="M6.5 3.5h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2Z" />
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg {...icon}>
      <path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 20l1.6-4.6A7.5 7.5 0 1 1 20 11.5Z" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg {...icon}>
      <path d="M5 12h13M12 5l7 7-7 7" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg {...icon}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function MicOffIcon() {
  return (
    <svg {...icon}>
      <path d="M15 9.3V6a3 3 0 0 0-5.7-1.3M9 9v2a3 3 0 0 0 5 2.2M19 11a7 7 0 0 1-1.1 3.8M5 11a7 7 0 0 0 11.2 5.6M12 18v3M3 3l18 18" />
    </svg>
  );
}

function CaptionsIcon() {
  return (
    <svg {...icon}>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M7 11h4M13 11h4M7 15h7" />
    </svg>
  );
}

function HangUpIcon() {
  return (
    <svg {...icon} className="size-7">
      <path d="M3.2 13.6c4.9-4.4 12.7-4.4 17.6 0 .5.5.5 1.2.1 1.7l-1.6 1.8c-.4.4-1 .5-1.5.2l-2.3-1.4a1.2 1.2 0 0 1-.5-1.2l.3-1.6a10.6 10.6 0 0 0-6.6 0l.3 1.6c.1.5-.1.9-.5 1.2l-2.3 1.4c-.5.3-1.1.2-1.5-.2l-1.6-1.8c-.4-.5-.4-1.2.1-1.7Z" />
    </svg>
  );
}

function ChecksIcon({ double }: { double: boolean }) {
  return (
    <svg viewBox="0 0 18 12" aria-hidden className="h-3 w-4 fill-none stroke-current stroke-[1.6]">
      <path d={double ? "m1 6.5 3.5 3.5L11 3.5M7.5 10l6.5-6.5" : "m3 6.5 3.5 3.5L13 3.5"} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-3 fill-none stroke-current stroke-2">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l2.5 1.5" strokeLinecap="round" />
    </svg>
  );
}

