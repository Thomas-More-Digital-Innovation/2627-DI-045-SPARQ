"""Conversation history: per conversation of some substance only a summary, made when it ends by the summary
LLM (Manage > AI connectors), the same for every agent.
What was said is never stored: not in the database, not in the logs (see app.bot)."""

import asyncio
from datetime import datetime
from functools import partial

from fastapi import APIRouter, Depends, HTTPException
from loguru import logger
from pipecat.frames.frames import EndFrame, ErrorFrame, Frame, LLMContextFrame, LLMTextFrame
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineParams, PipelineWorker
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.workers.runner import WorkerRunner
from sqlalchemy import delete, select

from app.auth import current_user, now
from app.config import language_name
from app.connectors import summary_settings
from app.db import Conversation, Session, User
from app.providers import create
from app.turns import without_marker
from app.usage import Meter

MAX_TRANSCRIPT = 30_000  # characters, the end of the conversation: fits any model's context
TIMEOUT = 60  # seconds: a hanging LLM must not keep the session around
# Only a conversation of some substance gets a summary (and a place in the history):
# at least this many words said by the user and the agent together.
MIN_WORDS = 300
# The sections of a summary, per language of the conversation; others: the LLM translates the English.
SECTIONS = {
    "en": ("In short", "Discussed", "Decided", "Still open"),
    "nl": ("In het kort", "Besproken", "Afgesproken", "Nog open"),
}


def _transcript(context: LLMContext) -> str:
    """What the user and the agent said (not the instructions or tool calls)."""
    names = {"user": "User", "assistant": "Agent"}
    lines = [
        f"{names[m['role']]}: {text}"
        for m in context.get_messages()
        if isinstance(m, dict) and m.get("role") in names and isinstance(m.get("content"), str)
        and (text := without_marker(m["content"]))
    ]
    return "\n".join(lines) if any(line.startswith("User:") for line in lines) else ""


async def summarise(context: LLMContext, language: str, http, user_id: int | None = None) -> str | None:
    """With the summary LLM set in Manage > AI connectors (not the agent's).
    None when nothing was said by the user, or the LLM gave no summary."""
    transcript = _transcript(context)
    if not transcript:
        return None
    short, discussed, decided, still_open = SECTIONS.get(language, SECTIONS["en"])
    request = LLMContext(messages=[{"role": "user", "content": transcript[-MAX_TRANSCRIPT:]}])
    llm = create(
        "llm", await asyncio.to_thread(summary_settings), language, http, rules="", max_tokens=700,
        meter=partial(Meter, "summary", user_id),
        system_prompt=(
            "Summarise this conversation between a user and an AI agent in markdown, with these sections:\n\n"
            f"## {short}\nOne or two sentences: what it was about and what came out of it.\n\n"
            f"## {discussed}\n- The main points, one short bullet each (at most 5), starting with the topic in **bold**.\n\n"
            f"## {decided}\n- What was decided or done, with names, dates and times.\n\n"
            f"## {still_open}\n- What still has to be done or answered.\n\n"
            "Leave out a section when there is nothing for it. Only what was really said: make nothing up. "
            "Answer with the summary only: no introduction, no code block, no other headings, links or tables. "
            f"Write to the user as 'you' and call the AI 'the agent'. Write everything in {language_name(language)}."
        ),
    )
    return (await _answer(llm, request)).strip() or None


class _Collector(FrameProcessor):
    """Keeps what the LLM writes."""

    def __init__(self):
        super().__init__()
        self.text = ""

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        if isinstance(frame, LLMTextFrame):
            self.text += frame.text
        await self.push_frame(frame, direction)


async def _answer(llm, request: LLMContext) -> str:
    """One question to the LLM, in a pipeline of its own: Pipecat's run_inference doesn't tell
    which tokens were used."""
    collector = _Collector()
    worker = PipelineWorker(Pipeline([llm, collector]), params=PipelineParams(enable_usage_metrics=True))
    errors: list[ErrorFrame] = []

    @worker.event_handler("on_pipeline_error")
    async def on_pipeline_error(_worker, frame):
        errors.append(frame)

    runner = WorkerRunner(handle_sigint=False)
    await runner.add_workers(worker)
    await worker.queue_frames([LLMContextFrame(request), EndFrame()])
    await runner.run()
    if errors:
        raise RuntimeError("The summary LLM failed")  # its own text may hold what was said: not in the logs
    return collector.text


def save(user_id: int, agent: dict, started_at: datetime, summary: str | None):
    with Session() as db:
        db.add(Conversation(user_id=user_id, agent_id=agent.get("id"), agent_name=agent["name"],
                            started_at=started_at, ended_at=now(), summary=summary))
        db.commit()


def worth_summarising(transcript: str) -> bool:
    """Something said by the user, and enough words (MIN_WORDS)."""
    if not transcript:
        return False
    return len(transcript.split()) >= MIN_WORDS


async def summarise_and_save(context, language: str, http, user_id: int | None, agent: dict, started_at: datetime):
    """After a session. A short conversation (see worth_summarising) is not saved."""
    if not user_id or not worth_summarising(_transcript(context)):
        return
    try:
        summary = await asyncio.wait_for(summarise(context, language, http, user_id), TIMEOUT)
    except Exception as e:  # the history still shows the conversation took place
        logger.warning(f"Summary failed: {type(e).__name__}")
        summary = None
    await asyncio.to_thread(save, user_id, agent, started_at, summary)


router = APIRouter(prefix="/api/conversations")


@router.get("")
def list_conversations(user: User = Depends(current_user)):
    """Your own conversations, newest first."""
    with Session() as db:
        rows = db.scalars(
            select(Conversation).where(Conversation.user_id == user.id).order_by(Conversation.started_at.desc()).limit(500)
        )
        return [
            {
                "id": c.id,
                "agent_id": c.agent_id,
                "agent_name": c.agent_name,
                # Stored as UTC without zone: sent with it, so the browser shows local time.
                "started_at": c.started_at.isoformat() + "Z",
                "ended_at": c.ended_at.isoformat() + "Z",
                "summary": c.summary,
            }
            for c in rows
        ]


@router.delete("/{conversation_id}", status_code=204)
def delete_conversation(conversation_id: int, user: User = Depends(current_user)):
    with Session() as db:
        deleted = db.execute(
            delete(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == user.id)
        ).rowcount
        if not deleted:
            raise HTTPException(404, "Conversation not found")
        db.commit()
