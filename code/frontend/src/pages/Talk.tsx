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
import { SparqMark } from "../components/SparqMark";
import { iconButton, primaryButton } from "../components/ui";
import { useT } from "../i18n";
import { CONNECTOR_KINDS, fetchMe, listConnectorNames, type Agent } from "../lib/api";
import { client, connect } from "../lib/pipecat";
import { useAgentChoice } from "../stores/agent";
import { useAuth } from "../stores/auth";

type Turn = "idle" | "user" | "thinking" | "bot";

export function Talk() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const state = usePipecatClientTransportState();
  const { messages } = usePipecatConversation();
  const voice = useVoice();
  const [error, setError] = useState<string | null>(null);
  const agents = useLoaderData<Agent[]>(); // the agents this user may talk to
  const { agentId, choose } = useAgentChoice();
  // The chosen one, else the first: a removed or no longer shared agent is not kept.
  const agent = agents.find((a) => a.id === agentId) ?? agents[0] ?? null;

  const navigate = useNavigate();
  const live = state === "ready";
  const idle = state === "disconnected" || state === "error";
  const visible = messages.filter((m) => m.role !== "system");

  // A dropped connection is reported here too, not only a failed start.
  useRTVIClientEvent(RTVIEvent.Error, () => setError(t.talk.dropped));

  async function start() {
    setError(null);
    if (!agent) return;
    try {
      await connect(agent.id);
    } catch {
      // The session may have expired since this page loaded.
      if (!(await fetchMe())) return navigate("/login");
      // No LLM, STT or TTS set up: say so, instead of "try again".
      const kinds = new Set((await listConnectorNames().catch(() => [])).map((c) => c.kind));
      setError(CONNECTOR_KINDS.every((k) => kinds.has(k)) ? t.talk.noConnect : t.talk.noAi);
    }
  }

  return (
    <>
      <div className="mx-auto w-full max-w-2xl flex-1 px-5 pb-40">
        {!agent ? (
          <NoAgents />
        ) : visible.length === 0 ? (
          <Welcome name={user?.first_name ?? ""} live={live} agent={agent}
            agents={agents} onChoose={idle ? (a) => choose(a.id) : undefined} />
        ) : (
          <Conversation messages={visible} thinking={voice.turn === "thinking"} agent={agent} />
        )}
      </div>

      {agent && (
        <VoiceBar
          state={state}
          voice={voice}
          error={error}
          agent={agent}
          onStart={start}
          onStop={() => client.disconnect()}
        />
      )}
    </>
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

/** Greeting, the chosen agent, and (before a conversation) who else to pick. */
function Welcome(props: {
  name: string;
  live: boolean;
  agent: Agent;
  agents: Agent[];
  onChoose?: (agent: Agent) => void; // absent while a conversation runs
}) {
  const t = useT().talk;
  const { agent, onChoose } = props;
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
        {props.live ? t.listening.replace("{name}", agent.name) : t.choose}
      </p>
      {props.agents.length > 1 && (
        <ul className="mt-8 flex flex-wrap justify-center gap-2" aria-label={t.choose}>
          {props.agents.map((a) => (
            <li key={a.id}>
              <button
                aria-pressed={a.id === agent.id}
                disabled={!onChoose}
                onClick={() => onChoose?.(a)}
                className="flex items-center gap-2 rounded-full bg-white py-1.5 pr-4 pl-1.5 text-sm shadow-[0_6px_20px_-10px_rgb(29_27_34/0.25)] transition hover:-translate-y-0.5 disabled:opacity-40 disabled:hover:translate-y-0 aria-pressed:ring-2 aria-pressed:ring-lavender aria-pressed:disabled:opacity-100"
              >
                <AgentAvatar agent={a} className="size-7 text-xs" />
                {a.name}
                {a.shared_by && <span className="text-xs text-muted">· {a.shared_by}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-sm text-muted">{t.sayIt}</p>
    </section>
  );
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
  agent: Agent;
  onStart: () => void;
  onStop: () => void;
}) {
  const { state, voice, error } = props;
  const t = useT().talk;
  const { enableMic, isMicEnabled } = usePipecatClientMicControl();
  const idle = state === "disconnected" || state === "error";
  const ready = state === "ready";

  return (
    <div className="fixed inset-x-0 bottom-[calc(3.75rem+max(0.5rem,env(safe-area-inset-bottom)))] bg-gradient-to-t md:bottom-0 from-canvas via-canvas/90 to-transparent px-5 pt-10 pb-6">
      <div className="mx-auto flex max-w-md flex-col items-center gap-3">
        {error && (
          <p role="alert" className="text-sm text-flame">
            {error}
          </p>
        )}
        {idle ? (
          <button className={`${primaryButton} px-8 py-4 text-base`} onClick={props.onStart}>
            <MicIcon /> {t.start}
          </button>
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
