"""The voice pipeline: microphone -> STT -> LLM (with tools) -> TTS -> speaker.
And the chat: the same agent and tools, but only the LLM: typed text in, text out.

What is said stays in memory: when the session ends the summary LLM summarises it,
only the summary is stored (app.conversations), and the logs never contain it."""

import asyncio
import os
import sys
from datetime import datetime
from functools import partial

import aiohttp
from loguru import logger
from pipecat.audio.filters.rnnoise_filter import RNNoiseFilter
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADParams
from pipecat.frames.frames import LLMContextFrame, LLMRunFrame, LLMTextFrame
from pipecat.observers.user_bot_latency_observer import UserBotLatencyObserver
from pipecat.pipeline.pipeline import Pipeline
import pipecat.processors.frameworks.rtvi.models as RTVI
from pipecat.pipeline.worker import PipelineParams, PipelineWorker
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import (
    LLMContextAggregatorPair,
    LLMUserAggregatorParams,
)
from pipecat.runner.types import RunnerArguments
from pipecat.runner.utils import create_transport
from pipecat.transports.base_transport import BaseTransport, TransportParams
from pipecat.turns.user_turn_strategies import ExternalUserTurnStrategies
from pipecat.workers.runner import WorkerRunner

from app.config import CHAT_RULES, DEFAULT_LANGUAGE, LANGUAGES, language_name
from app.app_tools import AppTools
from app.auth import now
from app.connectors import session_settings
from app.conversations import summarise_and_save
from app import handover
from app.problems import ProblemReporter
from app.providers import KINDS, PROVIDERS, Settings, create
from app.tools import TOOLS
from app.turns import turn_settings
from app.usage import CallTimer, MessageCounter, Meter


# When a voice is heard (Silero VAD, after RNNoise removed background noise); whose turn it is,
# is decided in app.turns. Pipecat's defaults react to 0.2 s of any sound: a cough, a click or a
# door, and a breath in the middle of a sentence counted as the end of a turn.
#   confidence, min_volume: how sure, and how loud, before it counts as speech (default 0.7, 0.6)
#   start_secs: this much speech before it counts as a voice (default 0.2)
#   stop_secs:  this much silence before Smart Turn (Pipecat's default end-of-turn model) judges
#               whether the sentence is finished (default 0.2); it waits longer when it isn't
VAD = VADParams(confidence=0.8, min_volume=0.7, start_secs=0.4, stop_secs=0.3)

CHAT_IDLE = 30 * 60  # seconds without a message before a forgotten chat is closed


def build_worker(
    transport: BaseTransport,
    services: dict[str, Settings],
    language: str,
    agent: dict,
    http: aiohttp.ClientSession,
    apps: AppTools,
    history: list,
    user_id: int | None,
) -> tuple[PipelineWorker, LLMContext]:
    """Assemble the voice pipeline for one session."""
    context = LLMContext(messages=history, tools=[*TOOLS, *apps.schemas])
    apps.context = context
    stt = create("stt", services["stt"], language, http, meter=partial(Meter, "stt", user_id))
    user_aggregator, assistant_aggregator = LLMContextAggregatorPair(
        context,
        user_params=LLMUserAggregatorParams(
            vad_analyzer=SileroVADAnalyzer(params=VAD),
            **turn_settings(stt, language, PROVIDERS["llm"][services["llm"].provider].judges_turns),
        ),
    )
    llm = create("llm", services["llm"], language, http, session_prompt(agent, apps),
                 meter=partial(Meter, "llm", user_id))
    apps.register(llm)
    pipeline = Pipeline(
        [
            transport.input(),
            stt,
            user_aggregator,
            llm,
            create("tts", services["tts"], language, http, meter=partial(Meter, "tts", user_id)),
            transport.output(),
            assistant_aggregator,
        ]
    )
    worker = PipelineWorker(
        pipeline,
        params=PipelineParams(enable_metrics=True, enable_usage_metrics=True),
        observers=[latency_log()],
        rtvi_processor=ProblemReporter(services),
    )
    return worker, context


def build_chat(transport, services, language, agent, http, apps, history, user_id) -> tuple[PipelineWorker, LLMContext]:
    """A chat: only the LLM and the agent's apps, no STT or TTS. The browser sends each message
    (RTVI send-text) and gets the reply as the LLM writes it, over the connection's data channel."""
    context = LLMContext(messages=history, tools=[*TOOLS, *apps.schemas])
    apps.context = context
    # Nothing to listen to: a message is a whole turn.
    user_aggregator, assistant_aggregator = LLMContextAggregatorPair(
        context, user_params=LLMUserAggregatorParams(user_turn_strategies=ExternalUserTurnStrategies()),
    )
    llm = create("llm", services["llm"], language, http, session_prompt(agent, apps), CHAT_RULES,
                 meter=partial(Meter, "llm", user_id))
    apps.register(llm)
    worker = PipelineWorker(
        Pipeline([transport.input(), user_aggregator, llm, transport.output(), assistant_aggregator]),
        params=PipelineParams(enable_usage_metrics=True),  # the tokens used (app.usage)
        observers=[MessageCounter(user_id)],
        rtvi_processor=ProblemReporter(services),
        idle_timeout_secs=CHAT_IDLE,
        idle_timeout_frames=(LLMContextFrame, LLMTextFrame),
    )
    return worker, context


def session_prompt(agent: dict, apps: AppTools) -> str:
    # The date: tools take dates, and models don't know which day it is.
    return (agent_prompt(agent) + f"\n\nToday is {datetime.now().astimezone():%A %Y-%m-%d}."
            + "".join(f"\n\n{note}" for note in apps.notes))


def latency_log() -> UserBotLatencyObserver:
    """Per turn, where the wait between the user's last word and the agent's first went (waiting
    for the end of the turn, transcription, LLM, speech): only durations and service names, never
    what was said, so it is logged at INFO."""
    observer = UserBotLatencyObserver()

    @observer.event_handler("on_latency_breakdown")
    async def on_latency_breakdown(_observer, breakdown):
        logger.info("Turn latency:\n  " + "\n  ".join(breakdown.turn_contribution_lines()))

    return observer


def private_logs():
    """The Pipecat runner logs at DEBUG, which includes what is said (transcripts, the text
    sent to TTS). Conversations are never stored, so: INFO and up only (LOG_LEVEL in .env)."""
    logger.remove()
    logger.add(sys.stderr, level=os.getenv("LOG_LEVEL", "INFO").upper())


def first_name(body) -> str:
    """The logged-in user's first name, added to the session by app.auth (from the database)."""
    user = body.get("user") if isinstance(body, dict) else None
    name = user.get("first_name") if isinstance(user, dict) else None
    return " ".join(name.split())[:50] if isinstance(name, str) else ""


def session_language(agent: dict) -> str:
    """The agent's language: an agent always speaks (and listens in) one language."""
    language = agent.get("language")
    return language if language in LANGUAGES else DEFAULT_LANGUAGE


def session_agent(body) -> dict:
    """The agent the user chose, checked and loaded from the database by app.guard
    (which refuses to start a session without one)."""
    agent = body.get("agent") if isinstance(body, dict) else None
    if not (isinstance(agent, dict) and agent.get("name") and agent.get("system_prompt")):
        raise ValueError("A voice session needs an agent")
    return agent


def agent_prompt(agent: dict) -> str:
    role = f" Your role: {agent['role']}." if agent.get("role") else ""
    return f"Your name is {agent['name']}.{role}\n\n{agent['system_prompt']}"


async def bot(runner_args: RunnerArguments):
    """Called by the Pipecat runner for every new session."""
    async with aiohttp.ClientSession() as http:
        await run_session(runner_args, http)


async def run_session(runner_args: RunnerArguments, http: aiohttp.ClientSession):
    chat = runner_args.body.get("mode") == "chat"
    # RNNoise: background noise (fans, chatter, typing) out before anything listens to it.
    audio = {} if chat else {"audio_in_enabled": True, "audio_out_enabled": True, "audio_in_filter": RNNoiseFilter()}
    transport = await create_transport(runner_args, {"webrtc": lambda: TransportParams(**audio)})
    agent = session_agent(runner_args.body)
    language = session_language(agent)
    # The agent's connectors (or the defaults) with their API keys, models and voice.
    services = await asyncio.to_thread(session_settings, agent, language, ("llm",) if chat else KINDS)
    user = runner_args.body.get("user") or {}
    # The agent's apps, each with this user's own login (closed again when the session ends).
    apps = AppTools(user.get("id"), agent.get("apps") or [])
    await apps.open()
    try:
        user_id, conversation, context = await converse(runner_args, transport, services, language, agent, http, apps)
    finally:
        await apps.close()  # not kept open while the conversation waits for a next session
    # The session has ended; what was said is summarised (by the summary LLM), then forgotten.
    # Unless the user comes back to this agent in time (a call, a chat): then that session goes on with it.
    if await handover.ended(user_id, conversation, context.get_messages()):
        await summarise_and_save(context, language, http, user_id, agent, conversation.started_at)


async def converse(runner_args, transport, services, language, agent, http, apps):
    chat = runner_args.body.get("mode") == "chat"
    user_id = (runner_args.body.get("user") or {}).get("id")
    conversation = await handover.begin(user_id, agent.get("id"), now(), runner_args.body.get("continue") is True)
    history = conversation.messages
    worker, context = (build_chat if chat else build_worker)(
        transport, services, language, agent, http, apps, [*history], user_id)
    timer = CallTimer(user_id)
    runner = WorkerRunner(handle_sigint=runner_args.handle_sigint)
    await runner.add_workers(worker)

    greeting = (
        f"Greet the user by name in one or two short sentences: introduce yourself as "
        f"{agent['name']}, say what you help with (from your instructions), and invite them to "
        f"start. Speak {language_name(language)}. "
        # Without this, the model guesses the time of day ("good morning" at night).
        f"Local time: {datetime.now().astimezone():%A %H:%M}."
    )
    if name := first_name(runner_args.body):
        greeting += f" The user's first name is {name}."
    if history:
        greeting = (
            "The user now calls you, in the same conversation as before (the messages above). Don't introduce "
            "yourself and don't repeat what was said: in one short sentence, say you're on the line and pick up "
            f"where you were. Speak {language_name(language)}."
        )

    @worker.rtvi.event_handler("on_client_ready")
    async def on_client_ready(rtvi):
        # Whether the agent still knows the earlier messages: the app shows a new conversation if not.
        await rtvi.push_transport_message(RTVI.ServerMessage(data={"type": "session", "continued": bool(history)}))
        if chat:
            return  # the user writes first
        timer.start()
        context.add_message({"role": "developer", "content": greeting})
        await worker.queue_frames([LLMRunFrame()])

    @transport.event_handler("on_client_disconnected")
    async def on_client_disconnected(transport, client):
        logger.info("Client disconnected")
        await runner.cancel()

    try:
        await runner.run()
    finally:
        timer.stop()
    return user_id, conversation, context
