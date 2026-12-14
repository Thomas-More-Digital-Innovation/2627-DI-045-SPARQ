import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { AgentPicker } from "../components/AgentPicker";
import { Markdown } from "../components/Markdown";
import { daysLeft, useExpiryText } from "../components/Expiry";
import { SparqMark } from "../components/SparqMark";
import { iconButton, primaryButton, secondaryButton } from "../components/ui";
import { useT } from "../i18n";
import { CONNECTOR_KINDS, fetchMe, listConnectorNames, listExpiring, type Agent, type Expiring } from "../lib/api";
import { client, connect } from "../lib/pipecat";
import { isProblem, problemText } from "../lib/problem";
import { useAgentChoice } from "../stores/agent";
import { useAuth } from "../stores/auth";
import { useChat, type ChatItem } from "../stores/chat";

type Turn = "idle" | "user" | "thinking" | "bot";

export function Talk() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const state = usePipecatClientTransportState();
  const { messages } = usePipecatConversation();
  const voice = useVoice();
  const [error, setError] = useState<string | null>(null);
  const agents = useLoaderData<Agent[]>(); // the agents this user may talk to
  const { agentId, recent, choose } = useAgentChoice();
  const { mode, items, waiting, switching, begin, change } = useChat();
  const chatting = mode === "chat";
  // The chosen one, else the first: a removed or no longer shared agent is not kept.
  const agent = agents.find((a) => a.id === agentId) ?? agents[0] ?? null;

  const navigate = useNavigate();
  const live = state === "ready";
  const idle = state === "disconnected" || state === "error";
  const visible = chatting || switching ? [] : messages.filter((m) => m.role !== "system");
  const empty = visible.length === 0 && items.length === 0;

  // A dropped connection is reported here too, not only a failed start.
  useRTVIClientEvent(RTVIEvent.Error, () => setError(t.talk.dropped));
  // An AI service that fails (a limit, a key, not running): which one, and what to do about it.
  useRTVIClientEvent(RTVIEvent.ServerMessage, (data: unknown) => {
    if (isProblem(data)) setError(problemText(t.talk.problems, data));
  });
  // It works again.
  useRTVIClientEvent(RTVIEvent.BotStartedSpeaking, () => setError(null));

  async function start(mode: "call" | "chat") {
    setError(null);
    if (!agent) return;
    begin(mode);
    await open(agent.id, mode, false);
  }

  /** From calling to chatting or back, in the same conversation: the agent remembers it. */
  async function switchTo(next: "call" | "chat") {
    if (!agent || next === mode || !live || switching) return;
    setError(null);
    change(next, visible.flatMap(said));
    await client.disconnect().catch(() => undefined);
    await open(agent.id, next, true);
  }

  async function open(agentId: number, mode: "call" | "chat", goOn: boolean) {
    try {
      await connect(agentId, mode, goOn);
    } catch {
      useChat.setState({ switching: false });
      // The session may have expired since this page loaded.
      if (!(await fetchMe())) return navigate("/login");
      // No LLM, STT or TTS set up, or (admins see it) an expired API key: say so, instead of "try again".
      const [names, expiring] = await Promise.all([listConnectorNames().catch(() => []), listExpiring().catch(() => [])]);
      const kinds = new Set(names.map((c) => c.kind));
      const expired = expiring.find((i) => i.where === "connector" && daysLeft(i.expires_on) < 0);
      setError(!(mode === "chat" ? (["llm"] as const) : CONNECTOR_KINDS).every((k) => kinds.has(k)) ? t.talk.noAi
        : expired ? t.talk.keyExpired.replace("{name}", expired.name) : t.talk.noConnect);
    }
  }

  return (
    <>
      <div className="mx-auto w-full max-w-2xl flex-1 px-5 pb-52">
        {empty && <ExpiryNotice />}
        {!agent ? (
          <NoAgents />
        ) : empty ? (
          <Welcome name={user?.first_name ?? ""} live={live} chatting={chatting} agent={agent}
            agents={agents} recent={recent} onChoose={idle ? (a) => choose(a.id) : undefined} />
        ) : (
          <>
            {/* The chat, and what was said before switching; below it the call that runs now. */}
            {items.length > 0 && <ChatMessages items={items} waiting={waiting} agent={agent} />}
            {!chatting && <Conversation messages={visible} thinking={voice.turn === "thinking"} agent={agent} />}
          </>
        )}
      </div>

      {agent && (
        <VoiceBar
          state={state}
          voice={voice}
          error={error}
          chatting={chatting}
          switching={switching}
          onSwitch={switchTo}
          agent={agent}
          onStart={start}
          onError={setError}
          onStop={() => client.disconnect()}
        />
      )}
    </>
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

// Up to this many agents are all shown; with more, the recent ones and "All agents".
const SHOWN = 4;

/** Greeting, the chosen agent, and (before a conversation) who else to pick. */
function Welcome(props: {
  name: string;
  live: boolean;
  chatting: boolean;
  agent: Agent;
  agents: Agent[];
  recent: number[];
  onChoose?: (agent: Agent) => void; // absent while a conversation runs
}) {
  const t = useT().talk;
  const { agent, agents, onChoose } = props;
  const [picking, setPicking] = useState(false);
  // The chosen one first, then the recent ones, then the rest in their order.
  const order = [agent.id, ...props.recent];
  const quick = agents.length <= SHOWN ? agents
    : [...agents].sort((a, b) => rank(order, a.id) - rank(order, b.id)).slice(0, SHOWN - 1);
  return (
    <section className="flex flex-col items-center pt-[10vh] text-center">
      <AgentAvatar agent={agent} className="size-28 text-4xl shadow-[0_20px_60px_-20px_rgb(29_27_34/0.35)]" />
      <p className="mt-4 mb-8 text-sm text-muted">
        <span className="font-medium text-ink">{agent.name}</span>
        {agent.role && ` · ${agent.role}`}
      </p>
      <h1 className="text-4xl font-semibold tracking-tight text-balance md:text-5xl">
        {greeting(t.greeting)}, {props.name}.
      </h1>
      <p className="mt-4 text-lg text-muted">
        {props.live ? (props.chatting ? t.chatReady : t.listening).replace("{name}", agent.name) : t.choose}
      </p>
      {agents.length > 1 && (
        <ul className="mt-8 flex flex-wrap justify-center gap-2" aria-label={t.choose}>
          {quick.map((a) => (
            <li key={a.id}>
              <button
                aria-pressed={a.id === agent.id}
                disabled={!onChoose}
                onClick={() => onChoose?.(a)}
                className={chipClass}
              >
                <AgentAvatar agent={a} className="size-7 text-xs" />
                <span className="max-w-40 truncate">{a.name}</span>
              </button>
            </li>
          ))}
          {quick.length < agents.length && (
            <li>
              <button disabled={!onChoose} onClick={() => setPicking(true)} className={`${chipClass} pl-3`}>
                <svg viewBox="0 0 24 24" aria-hidden className="size-4 fill-none stroke-current stroke-2">
                  <path d="M4 6h16M4 12h16M4 18h10" strokeLinecap="round" />
                </svg>
                {t.allAgents.replace("{count}", String(agents.length))}
              </button>
            </li>
          )}
        </ul>
      )}
      {picking && onChoose && (
        <AgentPicker agents={agents} current={agent.id} onClose={() => setPicking(false)}
          onChoose={(a) => { onChoose(a); setPicking(false); }} />
      )}
      <p className="mt-6 text-sm text-muted">{t.sayIt}</p>
    </section>
  );
}

const chipClass =
  "flex items-center gap-2 rounded-full border border-line bg-white py-1.5 pr-4 pl-1.5 text-sm font-medium shadow-sm " +
  "transition hover:bg-field disabled:opacity-40 aria-pressed:border-lavender-deep/40 aria-pressed:bg-lavender-soft " +
  "aria-pressed:disabled:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender";

/** Position in the order; not in it: after all that are. */
function rank(order: number[], id: number) {
  const i = order.indexOf(id);
  return i === -1 ? order.length : i;
}

function Conversation(props: { messages: ConversationMessage[]; thinking: boolean; agent: Agent }) {
  const { messages, thinking, agent } = props;
  const t = useT();
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: scrollIntoView may return a Promise, and an effect must return nothing.
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, thinking]);

  return (
    <ol className="flex flex-col gap-8 pt-10">
      {messages.map((m) => (
        <Message key={m.createdAt + m.role} message={m} agent={agent} />
      ))}
      {thinking && (
        <li className="flex items-center gap-3" aria-label={t.talk.thinking.replace("{name}", agent.name)}>
          <AgentAvatar agent={agent} className="size-7 animate-pulse text-xs" />
          <Dots />
        </li>
      )}
      <div ref={end} />
    </ol>
  );
}

/** Calling or chatting: switches in the middle of the conversation. */
function ModeSwitch(props: { chatting: boolean; disabled: boolean; onSwitch: (mode: "call" | "chat") => void }) {
  const t = useT().talk;
  return (
    <div role="group" aria-label={t.modes} className="flex rounded-full border border-line bg-white p-1 shadow-sm">
      {(["call", "chat"] as const).map((mode) => {
        const current = (mode === "chat") === props.chatting;
        return (
          <button
            key={mode}
            aria-pressed={current}
            disabled={props.disabled && !current}
            onClick={() => props.onSwitch(mode)}
            className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition disabled:opacity-40 ` +
              `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender ` +
              (current ? "bg-ink text-white" : "text-muted hover:bg-field hover:text-ink")}
          >
            {mode === "call" ? <PhoneIcon /> : <ChatIcon />} {t[mode]}
          </button>
        );
      })}
    </div>
  );
}

/** What was said in a call, as plain text: kept on the page after switching to the chat. */
function said(m: ConversationMessage): Pick<ChatItem, "role" | "text">[] {
  if (m.role !== "user" && m.role !== "assistant") return [];
  const words = m.parts.map((p) => text(p.text)).filter((p) => typeof p === "string").join(" ").trim();
  return words ? [{ role: m.role === "user" ? "user" : "agent", text: words }] : [];
}

/** A chat: what you typed, the reply as it is written, and what the agent looked up or did. */
function ChatMessages({ items, waiting, agent }: { items: ChatItem[]; waiting: boolean; agent: Agent }) {
  const t = useT().talk;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [items, waiting]);

  return (
    <ol className="flex flex-col gap-6 pt-10" aria-live="polite">
      {items.map((item) =>
        item.role === "user" ? (
          <li key={item.id} className="max-w-[80%] self-end rounded-3xl rounded-br-lg bg-lavender-soft px-5 py-3 leading-relaxed break-words whitespace-pre-wrap">
            {item.text}
          </li>
        ) : item.role === "action" ? (
          <li key={item.id} className="flex items-center gap-2 pl-10 text-sm text-muted">
            <span className="size-1.5 rounded-full bg-teal" />
            {item.done ? t.lookedUp : t.lookingUp}
            {item.text && `: ${t.actions[item.text] ?? item.text.replaceAll("_", " ")}`}
          </li>
        ) : (
          <li key={item.id} className="flex gap-3">
            <AgentAvatar agent={agent} className="mt-0.5 size-7 shrink-0 text-xs" />
            <div className="min-w-0 flex-1 break-words"><Markdown>{item.text}</Markdown></div>
          </li>
        ),
      )}
      {waiting && (
        <li className="flex items-center gap-3" aria-label={t.thinking.replace("{name}", agent.name)}>
          <AgentAvatar agent={agent} className="size-7 animate-pulse text-xs" />
          <Dots />
        </li>
      )}
      <div ref={end} />
    </ol>
  );
}

const MAX_MESSAGE = 4000; // characters

/** Where you type: Enter sends, Shift+Enter starts a new line. */
function Composer(props: { agent: Agent; ready: boolean; onStop: () => void; onError: (error: string | null) => void }) {
  const t = useT().talk;
  const send = useChat((s) => s.send);
  const [text, setText] = useState("");
  const label = t.message.replace("{name}", props.agent.name);
  const sendable = props.ready && text.trim() !== "";

  async function submit() {
    if (!sendable) return;
    const message = text.trim();
    setText("");
    props.onError(null);
    try {
      await send(message);
    } catch {
      setText(message);
      props.onError(t.notSent);
    }
  }

  return (
    <form
      className="flex w-full items-end gap-2 rounded-3xl bg-white p-2 pl-5 shadow-[0_12px_40px_-12px_rgb(29_27_34/0.2)]"
      onSubmit={(e) => { e.preventDefault(); void submit(); }}
    >
      <textarea
        autoFocus
        rows={1}
        maxLength={MAX_MESSAGE}
        value={text}
        aria-label={label}
        placeholder={props.ready ? label : t.status.connecting}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // isComposing: Enter that confirms a character (Japanese, accents) doesn't send.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
        className="field-sizing-content max-h-40 min-h-9 flex-1 resize-none bg-transparent py-1.5 leading-relaxed placeholder:text-muted focus:outline-none"
      />
      <button type="submit" disabled={!sendable} aria-label={t.send} className={`${iconButton} bg-ink text-white hover:bg-ink/85`}>
        <SendIcon />
      </button>
      <button type="button" onClick={props.onStop} aria-label={t.end} className={iconButton}>
        <StopIcon />
      </button>
    </form>
  );
}

function Message({ message, agent }: { message: ConversationMessage; agent: Agent }) {
  const t = useT().talk;
  if (message.role === "function_call") {
    const call = message.functionCall;
    return (
      <li className="flex items-center gap-2 pl-10 text-sm text-muted">
        <span className="size-1.5 rounded-full bg-teal" />
        {call?.status === "completed" ? t.lookedUp : t.lookingUp}
        {call?.function_name && `: ${t.actions[call.function_name] ?? call.function_name.replaceAll("_", " ")}`}
      </li>
    );
  }

  const content = message.parts.map((p, i) => <span key={i}>{text(p.text)} </span>);

  if (message.role === "user") {
    return (
      <li className="max-w-[80%] self-end rounded-3xl rounded-br-lg bg-lavender-soft px-5 py-3 leading-relaxed">
        {content}
      </li>
    );
  }
  return (
    <li className="flex gap-3">
      <AgentAvatar agent={agent} className="mt-0.5 size-7 text-xs" />
      <p className="text-[1.075rem] leading-relaxed">{content}</p>
    </li>
  );
}

function VoiceBar(props: {
  state: string;
  voice: ReturnType<typeof useVoice>;
  error: string | null;
  chatting: boolean;
  switching: boolean;
  onSwitch: (mode: "call" | "chat") => void;
  agent: Agent;
  onStart: (mode: "call" | "chat") => void;
  onError: (error: string | null) => void;
  onStop: () => void;
}) {
  const { state, voice, error } = props;
  const t = useT().talk;
  const { enableMic, isMicEnabled } = usePipecatClientMicControl();
  const idle = !props.switching && (state === "disconnected" || state === "error");
  const ready = state === "ready" && !props.switching;

  return (
    <div className="fixed inset-x-0 bottom-[calc(3.75rem+max(0.5rem,env(safe-area-inset-bottom)))] bg-gradient-to-t md:bottom-0 from-canvas via-canvas/90 to-transparent px-5 pt-10 pb-6">
      <div className="mx-auto flex max-w-md flex-col items-center gap-3">
        {error && (
          <p role="alert" className="rounded-2xl bg-white px-4 py-3 text-center text-sm text-flame shadow-sm ring-1 ring-flame/30 ring-inset">
            {error}
          </p>
        )}
        {!idle && <ModeSwitch chatting={props.chatting} disabled={!ready} onSwitch={props.onSwitch} />}
        {idle ? (
          <div className="flex gap-3">
            <button className={`${primaryButton} px-7 py-4 text-base`} onClick={() => props.onStart("call")}>
              <PhoneIcon /> {t.call}
            </button>
            <button className={`${secondaryButton} px-7 py-4 text-base`} onClick={() => props.onStart("chat")}>
              <ChatIcon /> {t.chat}
            </button>
          </div>
        ) : props.chatting ? (
          <Composer agent={props.agent} ready={ready} onStop={props.onStop} onError={props.onError} />
        ) : (
          <div className="flex w-full items-center gap-3 rounded-full bg-white p-2 pl-3 shadow-[0_12px_40px_-12px_rgb(29_27_34/0.2)]">
            <SparqMark
              lit={ready}
              userLevel={isMicEnabled ? voice.userLevel : 0}
              botLevel={voice.botLevel}
              thinking={ready && voice.turn === "thinking"}
              className="size-11 shrink-0"
            />
            <span className="flex-1 text-sm text-muted" aria-live="polite">
              {status(t.status, state, voice.turn, isMicEnabled).replace("{name}", props.agent.name)}
            </span>
            <button
              className={iconButton}
              onClick={() => enableMic(!isMicEnabled)}
              disabled={!ready}
              aria-label={isMicEnabled ? t.micOff : t.micOn}
            >
              {isMicEnabled ? <MicIcon /> : <MicOffIcon />}
            </button>
            <button
              className={`${iconButton} bg-ink text-white hover:bg-ink/85`}
              onClick={props.onStop}
              aria-label={t.end}
            >
              <StopIcon />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Whose turn it is, and how loud. */
function useVoice() {
  const [turn, setTurn] = useState<Turn>("idle");
  const [userLevel, setUserLevel] = useState(0);
  const [botLevel, setBotLevel] = useState(0);

  useRTVIClientEvent(RTVIEvent.UserStartedSpeaking, () => setTurn("user"));
  useRTVIClientEvent(RTVIEvent.UserStoppedSpeaking, () => setTurn("thinking"));
  useRTVIClientEvent(RTVIEvent.BotStartedSpeaking, () => setTurn("bot"));
  useRTVIClientEvent(RTVIEvent.BotStoppedSpeaking, () => setTurn("idle"));
  useRTVIClientEvent(RTVIEvent.Disconnected, () => setTurn("idle"));
  // No answer is coming: don't keep "thinking".
  useRTVIClientEvent(RTVIEvent.ServerMessage, (data: unknown) => {
    if (isProblem(data)) setTurn("idle");
  });
  useRTVIClientEvent(RTVIEvent.ClientUserAudioLevel, setUserLevel);
  useRTVIClientEvent(RTVIEvent.ClientBotAudioLevel, (level) => setBotLevel(level));

  return { turn, userLevel, botLevel };
}

type StatusTexts = ReturnType<typeof useT>["talk"]["status"];

function status(t: StatusTexts, state: string, turn: Turn, micOn: boolean): string {
  if (state !== "ready") return t.connecting;
  if (!micOn) return t.micOff;
  return t[turn];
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

function PhoneIcon() {
  return (
    <svg {...icon}>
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
      <path d="M12 19V5M6 11l6-6 6 6" />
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

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden>
      <rect x="6" y="6" width="12" height="12" rx="2.5" />
    </svg>
  );
}
