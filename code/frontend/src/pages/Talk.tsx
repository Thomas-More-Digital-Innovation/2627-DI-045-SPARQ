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
import { useNavigate } from "react-router";

import { SparqMark } from "../components/SparqMark";
import { chip, iconButton, primaryButton } from "../components/ui";
import { fetchMe } from "../lib/api";
import { client, connect } from "../lib/pipecat";
import { useAuth } from "../stores/auth";

type Turn = "idle" | "user" | "thinking" | "bot";

// Readable names for the backend's tools (app/tools).
const ACTIONS: Record<string, string> = { get_current_time: "datum en tijd" };

// Conversation starters: things to say out loud once the conversation runs.
const STARTERS = [
  { text: "Help me een knoop doorhakken", tint: "bg-ember-soft" },
  { text: "Laten we mijn week doornemen", tint: "bg-teal-soft" },
  { text: "Ik wil sparren over een idee", tint: "bg-lavender-soft" },
];

export function Talk() {
  const user = useAuth((s) => s.user);
  const state = usePipecatClientTransportState();
  const { messages } = usePipecatConversation();
  const voice = useVoice();
  const [error, setError] = useState<string | null>(null);

  const navigate = useNavigate();
  const live = state === "ready";
  const visible = messages.filter((m) => m.role !== "system");

  // A dropped connection is reported here too, not only a failed start.
  useRTVIClientEvent(RTVIEvent.Error, () => setError("De verbinding met Sparq viel weg."));

  async function start() {
    setError(null);
    try {
      await connect();
    } catch {
      // The session may have expired since this page loaded.
      if (!(await fetchMe())) return navigate("/login");
      setError("Kon geen verbinding maken met Sparq. Probeer het zo nog eens.");
    }
  }

  return (
    <>
      <div className="mx-auto w-full max-w-2xl flex-1 px-5 pb-40">
        {visible.length === 0 ? (
          <Welcome name={user?.first_name ?? ""} live={live} />
        ) : (
          <Conversation messages={visible} thinking={voice.turn === "thinking"} />
        )}
      </div>

      <VoiceBar
        state={state}
        voice={voice}
        error={error}
        onStart={start}
        onStop={() => client.disconnect()}
      />
    </>
  );
}

function Welcome({ name, live }: { name: string; live: boolean }) {
  return (
    <section className="flex flex-col items-center pt-[12vh] text-center">
      <SparqMark className="mb-10 w-24" />
      <h1 className="text-4xl font-semibold tracking-tight text-balance md:text-5xl">
        {greeting()}, {name}.
      </h1>
      <p className="mt-4 text-lg text-muted">
        {live ? "Ik luister. Waar wil je het over hebben?" : "Waar wil je vandaag over sparren?"}
      </p>
      <ul className="mt-10 flex flex-wrap justify-center gap-2">
        {STARTERS.map((s) => (
          <li key={s.text} className={`${chip} ${s.tint}`}>
            “{s.text}”
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted">Zeg het gewoon hardop zodra het gesprek loopt.</p>
    </section>
  );
}

function Conversation({ messages, thinking }: { messages: ConversationMessage[]; thinking: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: scrollIntoView may return a Promise, and an effect must return nothing.
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, thinking]);

  return (
    <ol className="flex flex-col gap-8 pt-10">
      {messages.map((m) => (
        <Message key={m.createdAt + m.role} message={m} />
      ))}
      {thinking && (
        <li className="flex items-center gap-3" aria-label="Sparq denkt na">
          <SparqMark thinking lit className="size-7" />
          <Dots />
        </li>
      )}
      <div ref={end} />
    </ol>
  );
}

function Message({ message }: { message: ConversationMessage }) {
  if (message.role === "function_call") {
    const call = message.functionCall;
    return (
      <li className="flex items-center gap-2 pl-10 text-sm text-muted">
        <span className="size-1.5 rounded-full bg-teal" />
        {call?.status === "completed" ? "Opgezocht" : "Even opzoeken"}
        {call?.function_name && `: ${ACTIONS[call.function_name] ?? call.function_name}`}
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
      <SparqMark lit className="mt-0.5 size-7 shrink-0" />
      <p className="text-[1.075rem] leading-relaxed">{content}</p>
    </li>
  );
}

function VoiceBar(props: {
  state: string;
  voice: ReturnType<typeof useVoice>;
  error: string | null;
  onStart: () => void;
  onStop: () => void;
}) {
  const { state, voice, error } = props;
  const { enableMic, isMicEnabled } = usePipecatClientMicControl();
  const idle = state === "disconnected" || state === "error";
  const ready = state === "ready";

  return (
    <div className="fixed inset-x-0 bottom-0 bg-gradient-to-t from-canvas via-canvas/90 to-transparent px-5 pt-10 pb-6">
      <div className="mx-auto flex max-w-md flex-col items-center gap-3">
        {error && (
          <p role="alert" className="text-sm text-flame">
            {error}
          </p>
        )}
        {idle ? (
          <button className={`${primaryButton} px-8 py-4 text-base`} onClick={props.onStart}>
            <MicIcon /> Start gesprek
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
              {status(state, voice.turn, isMicEnabled)}
            </span>
            <button
              className={iconButton}
              onClick={() => enableMic(!isMicEnabled)}
              disabled={!ready}
              aria-label={isMicEnabled ? "Microfoon dempen" : "Microfoon aanzetten"}
            >
              {isMicEnabled ? <MicIcon /> : <MicOffIcon />}
            </button>
            <button
              className={`${iconButton} bg-ink text-white hover:bg-ink/85`}
              onClick={props.onStop}
              aria-label="Gesprek beëindigen"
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

function status(state: string, turn: Turn, micOn: boolean): string {
  if (state !== "ready") return "Verbinden…";
  if (!micOn) return "Microfoon staat uit";
  return { idle: "Ik luister…", user: "Ik hoor je", thinking: "Even nadenken…", bot: "Sparq praat" }[turn];
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return "Goedenacht";
  if (hour < 12) return "Goedemorgen";
  if (hour < 18) return "Goedemiddag";
  return "Goedenavond";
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
