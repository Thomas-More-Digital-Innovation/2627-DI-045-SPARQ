"""The voice pipeline: microphone -> STT -> LLM (with tools) -> TTS -> speaker.

What is said stays in memory: when the session ends the summary LLM summarises it,
only the summary is stored (app.conversations), and the logs never contain it."""

import asyncio
import os
import sys
from datetime import datetime

import aiohttp
from loguru import logger
from pipecat.audio.filters.rnnoise_filter import RNNoiseFilter
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADParams
from pipecat.frames.frames import LLMRunFrame
from pipecat.observers.user_bot_latency_observer import UserBotLatencyObserver
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineParams, PipelineWorker
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import (
    LLMContextAggregatorPair,
    LLMUserAggregatorParams,
)
from pipecat.runner.types import RunnerArguments
from pipecat.runner.utils import create_transport
from pipecat.transports.base_transport import BaseTransport, TransportParams
from pipecat.workers.runner import WorkerRunner

from app.config import DEFAULT_LANGUAGE, LANGUAGES, language_name
from app.app_tools import AppTools
from app.auth import now
from app.connectors import session_settings
from app.conversations import summarise_and_save
from app.problems import ProblemReporter
from app.providers import PROVIDERS, Settings, create
from app.tools import TOOLS
from app.turns import turn_settings


# When a voice is heard (Silero VAD, after RNNoise removed background noise); whose turn it is,
# is decided in app.turns. Pipecat's defaults react to 0.2 s of any sound: a cough, a click or a
# door, and a breath in the middle of a sentence counted as the end of a turn.
#   confidence, min_volume: how sure, and how loud, before it counts as speech (default 0.7, 0.6)
#   start_secs: this much speech before it counts as a voice (default 0.2)
#   stop_secs:  this much silence before Smart Turn (Pipecat's default end-of-turn model) judges
#               whether the sentence is finished (default 0.2); it waits longer when it isn't
VAD = VADParams(confidence=0.8, min_volume=0.7, start_secs=0.4, stop_secs=0.3)


def build_worker(
    transport: BaseTransport,
    services: dict[str, Settings],
    language: str,
    agent: dict,
    http: aiohttp.ClientSession,
    apps: AppTools,
) -> tuple[PipelineWorker, LLMContext]:
    """Assemble the voice pipeline for one session."""
    context = LLMContext(tools=[*TOOLS, *apps.schemas])
    apps.context = context
    stt = create("stt", services["stt"], language, http)
    user_aggregator, assistant_aggregator = LLMContextAggregatorPair(
        context,
        user_params=LLMUserAggregatorParams(
            vad_analyzer=SileroVADAnalyzer(params=VAD),
            **turn_settings(stt, language, PROVIDERS["llm"][services["llm"].provider].judges_turns),
        ),
    )
    # The date: tools take dates, and models don't know which day it is.
    prompt = (agent_prompt(agent) + f"\n\nToday is {datetime.now().astimezone():%A %Y-%m-%d}."
              + "".join(f"\n\n{note}" for note in apps.notes))
    llm = create("llm", services["llm"], language, http, prompt)
    apps.register(llm)
    pipeline = Pipeline(
        [
            transport.input(),
            stt,
            user_aggregator,
            llm,
            create("tts", services["tts"], language, http),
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
    transport = await create_transport(
        runner_args,
        # RNNoise: background noise (fans, chatter, typing) out before anything listens to it.
        {"webrtc": lambda: TransportParams(audio_in_enabled=True, audio_out_enabled=True,
                                           audio_in_filter=RNNoiseFilter())},
    )
    agent = session_agent(runner_args.body)
    language = session_language(agent)
    # The agent's connectors (or the defaults) with their API keys, models and voice.
    services = await asyncio.to_thread(session_settings, agent, language)
    user = runner_args.body.get("user") or {}
    # The agent's apps, each with this user's own login (closed again when the session ends).
    apps = AppTools(user.get("id"), agent.get("apps") or [])
    await apps.open()
    try:
        await converse(runner_args, transport, services, language, agent, http, apps)
    finally:
        await apps.close()


async def converse(runner_args, transport, services, language, agent, http, apps):
    worker, context = build_worker(transport, services, language, agent, http, apps)
    started_at = now()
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

    @worker.rtvi.event_handler("on_client_ready")
    async def on_client_ready(rtvi):
        context.add_message({"role": "developer", "content": greeting})
        await worker.queue_frames([LLMRunFrame()])

    @transport.event_handler("on_client_disconnected")
    async def on_client_disconnected(transport, client):
        logger.info("Client disconnected")
        await runner.cancel()

    await runner.run()
    # The pipeline has stopped; what was said is summarised (by the summary LLM), then forgotten.
    user = runner_args.body.get("user") or {}
    await summarise_and_save(context, language, http, user.get("id"), agent, started_at)
