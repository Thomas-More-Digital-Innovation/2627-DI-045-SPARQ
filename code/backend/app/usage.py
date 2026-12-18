"""What Sparq uses per day: the LLM (conversations and summaries apart), STT and
TTS, how long was called and how many chat messages were sent. Admins see it in Manage > Usage.

Only totals per day and user are stored, never what was said."""

import asyncio
import time
from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from loguru import logger
from pipecat.observers.base_observer import BaseObserver, FramePushed
from pipecat.processors.frameworks.rtvi import RTVIProcessor
from pipecat.processors.frameworks.rtvi.frames import RTVISendTextFrame
from pipecat.processors.metrics.frame_processor_metrics import FrameProcessorMetrics
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.admin import require_admin
from app.db import Session, Usage, User
from app.providers import PROVIDERS

# What is counted. "summary" is the LLM too, but for the summary after a conversation.
AI_KINDS = {"llm": "llm", "summary": "llm", "stt": "stt", "tts": "tts"}  # -> the kind of connector
CALL_STEP = 30  # seconds between two records of a running call

# --- Counting -----------------------------------------------------------------------

_writing: set[asyncio.Task] = set()  # asyncio itself keeps only weak references


def _add(kind: str, user_id: int, provider: str, model: str, amounts: dict):
    row = insert(Usage).values(day=date.today(), kind=kind, user_id=user_id, provider=provider, model=model, **amounts)
    with Session() as db:
        db.execute(row.on_conflict_do_update(
            index_elements=["day", "user_id", "kind", "provider", "model"],
            set_={name: getattr(Usage, name) + row.excluded[name] for name in amounts},
        ))
        db.commit()


async def _record(kind, user_id, provider, model, amounts):
    try:
        await asyncio.to_thread(_add, kind, user_id, provider, model, amounts)
    except Exception as e:  # counting must never disturb a conversation
        logger.warning(f"Usage not recorded ({kind}): {type(e).__name__}")


def record(kind: str, user_id: int | None, provider: str = "", model: str | None = None, **amounts):
    """Adds to today's totals of the user, in the background: at once, so nothing is lost if a
    session breaks off. No user: 0."""
    task = asyncio.create_task(_record(kind, user_id or 0, provider, model or "", amounts))
    _writing.add(task)
    task.add_done_callback(_writing.discard)


class Meter(FrameProcessorMetrics):
    """Given to a service (app.providers.create): Pipecat reports here what the service used."""

    def __init__(self, kind: str, user_id: int | None, provider: str, model: str | None):
        super().__init__()
        self._kind, self._user, self._provider, self._model = kind, user_id, provider, model

    def _count(self, **amounts):
        # No model set: the name of the provider's default, as Pipecat knows it.
        named = PROVIDERS[AI_KINDS[self._kind]][self._provider].model
        record(self._kind, self._user, self._provider, self._model or (self._model_name() if named else None), **amounts)

    async def start_llm_usage_metrics(self, tokens):
        cached = tokens.cache_read_input_tokens or 0
        # Input always includes what came from the cache. Anthropic reports it apart.
        apart = cached + (tokens.cache_creation_input_tokens or 0) if self._provider == "anthropic" else 0
        self._count(input_tokens=tokens.prompt_tokens + apart, cached_tokens=cached,
                    output_tokens=tokens.completion_tokens)
        return await super().start_llm_usage_metrics(tokens)

    async def start_stt_usage_metrics(self, usage):
        self._count(amount=usage.audio_seconds)
        return await super().start_stt_usage_metrics(usage)

    async def start_tts_usage_metrics(self, text):
        self._count(amount=len(text))
        return await super().start_tts_usage_metrics(text)


class MessageCounter(BaseObserver):
    """Counts the messages a user types in a chat."""

    def __init__(self, user_id: int | None):
        super().__init__()
        self._user = user_id

    async def on_push_frame(self, data: FramePushed):
        # Every processor passes the frame on: count it where it enters.
        if isinstance(data.frame, RTVISendTextFrame) and isinstance(data.source, RTVIProcessor):
            record("chat", self._user, amount=1)


class CallTimer:
    """How long the user is on the line: from start() until stop()."""

    def __init__(self, user_id: int | None):
        self._user = user_id
        self._since = 0.0
        self._task: asyncio.Task | None = None

    def start(self):
        if self._task is None:
            self._since = time.monotonic()
            self._task = asyncio.create_task(self._run())

    def stop(self):
        if self._task:
            self._task.cancel()
            self._task = None
            self._count()

    async def _run(self):
        while True:
            await asyncio.sleep(CALL_STEP)
            self._count()

    def _count(self):
        now = time.monotonic()
        record("call", self._user, amount=now - self._since)
        self._since = now


# --- The dashboard -------------------------------------------------------------------

router = APIRouter(prefix="/admin/usage", dependencies=[Depends(require_admin)])


def _empty() -> dict:
    return {"call_seconds": 0.0, "messages": 0, "stt_seconds": 0.0, "tts_characters": 0,
            **{kind: {"input_tokens": 0, "output_tokens": 0} for kind in ("llm", "summary")}}


def _add_to(totals: dict, u: Usage):
    if u.kind in ("llm", "summary"):
        totals[u.kind]["input_tokens"] += u.input_tokens
        totals[u.kind]["output_tokens"] += u.output_tokens
    elif u.kind == "stt":
        totals["stt_seconds"] += u.amount
    elif u.kind == "tts":
        totals["tts_characters"] += round(u.amount)
    elif u.kind == "call":
        totals["call_seconds"] += u.amount
    elif u.kind == "chat":
        totals["messages"] += round(u.amount)


@router.get("")
def usage(days: Annotated[int, Query(ge=1, le=366)] = 30):
    """days: every day of the period (also the empty ones), oldest first. users: the totals of the
    period per user who used something (user_id 0: not known; name None: deleted since)."""
    first = date.today() - timedelta(days=days - 1)
    with Session() as db:
        rows = db.scalars(select(Usage).where(Usage.day >= first)).all()
        names = {u.id: u for u in db.scalars(select(User).where(User.id.in_({r.user_id for r in rows})))}
    per_day = {first + timedelta(days=n): {"day": first + timedelta(days=n), **_empty()} for n in range(days)}
    per_user = {}
    for u in rows:
        if u.day in per_day:
            _add_to(per_day[u.day], u)
            if u.user_id not in per_user:
                user = names.get(u.user_id)
                per_user[u.user_id] = {
                    "user_id": u.user_id,
                    "name": f"{user.first_name} {user.last_name}" if user else None,
                    "email": user.email if user else None,
                    **_empty(),
                }
            _add_to(per_user[u.user_id], u)
    return {"days": list(per_day.values()), "users": list(per_user.values())}
