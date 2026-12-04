"""The voice pipeline: microphone -> STT -> LLM (with tools) -> TTS -> speaker."""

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

from app.config import DEFAULT_LANGUAGE, LANGUAGES, Config, language_name, load_config
from app.services import create_llm, create_stt, create_tts
from app.tools import TOOLS


def build_worker(
    transport: BaseTransport, config: Config, language: str, http: aiohttp.ClientSession
) -> tuple[PipelineWorker, LLMContext]:
    """Assemble the voice pipeline for one session."""
    context = LLMContext(tools=TOOLS)
    user_aggregator, assistant_aggregator = LLMContextAggregatorPair(
        context,
        user_params=LLMUserAggregatorParams(vad_analyzer=SileroVADAnalyzer()),
    )
    pipeline = Pipeline(
        [
            transport.input(),
            create_stt(config, language),
            user_aggregator,
            create_llm(config, language),
            create_tts(config, language, http),
            transport.output(),
            assistant_aggregator,
        ]
    )
    worker = PipelineWorker(
        pipeline,
        params=PipelineParams(enable_metrics=True, enable_usage_metrics=True),
    )
    return worker, context


def first_name(body) -> str:
    """The logged-in user's first name, added to the session by app.auth (from the database)."""
    user = body.get("user") if isinstance(body, dict) else None
    name = user.get("first_name") if isinstance(user, dict) else None
    return " ".join(name.split())[:50] if isinstance(name, str) else ""


def session_language(body) -> str:
    """The language from the user's settings (added by app.auth), else the default."""
    user = body.get("user") if isinstance(body, dict) else None
    language = user.get("language") if isinstance(user, dict) else None
    return language if language in LANGUAGES else DEFAULT_LANGUAGE


async def bot(runner_args: RunnerArguments):
    """Called by the Pipecat runner for every new session."""
    async with aiohttp.ClientSession() as http:
        await run_session(runner_args, http)


async def run_session(runner_args: RunnerArguments, http: aiohttp.ClientSession):
    config = load_config()
    transport = await create_transport(
        runner_args,
        {"webrtc": lambda: TransportParams(audio_in_enabled=True, audio_out_enabled=True)},
    )
    language = session_language(runner_args.body)
    worker, context = build_worker(transport, config, language, http)
    runner = WorkerRunner(handle_sigint=runner_args.handle_sigint)
    await runner.add_workers(worker)

    greeting = (
        "Greet the user warmly in one short sentence and ask what they would like to think "
        f"through. Speak {language_name(language)}. "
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
