"""The voice pipeline: microphone -> STT -> LLM (with tools) -> TTS -> speaker.

What is said stays in memory: when the session ends the agent's LLM summarises it,
only the summary is stored (app.conversations), and the logs never contain it."""

import asyncio
import os
import sys
from datetime import datetime

import aiohttp
from loguru import logger
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.frames.frames import LLMRunFrame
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
from app.auth import now
from app.connectors import session_settings
from app.conversations import summarise_and_save
from app.providers import Settings, create
from app.tools import TOOLS


def build_worker(
    transport: BaseTransport,
    services: dict[str, Settings],
    language: str,
    agent: dict,
    http: aiohttp.ClientSession,
) -> tuple[PipelineWorker, LLMContext]:
    """Assemble the voice pipeline for one session."""
    context = LLMContext(tools=TOOLS)
    user_aggregator, assistant_aggregator = LLMContextAggregatorPair(
        context,
        user_params=LLMUserAggregatorParams(vad_analyzer=SileroVADAnalyzer()),
    )
    llm = create("llm", services["llm"], language, http, agent_prompt(agent))
    pipeline = Pipeline(
        [
            transport.input(),
            create("stt", services["stt"], language, http),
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
    )
    return worker, context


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
        {"webrtc": lambda: TransportParams(audio_in_enabled=True, audio_out_enabled=True)},
    )
    agent = session_agent(runner_args.body)
    language = session_language(agent)
    # The agent's connectors (or the defaults) with their API keys, models and voice.
    services = await asyncio.to_thread(session_settings, agent, language)
    worker, context = build_worker(transport, services, language, agent, http)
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
