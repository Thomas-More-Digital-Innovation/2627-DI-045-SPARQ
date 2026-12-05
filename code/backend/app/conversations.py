"""Conversation history: per conversation only a summary, made when it ends by the summary
LLM (Manage > AI connectors), the same for every agent.
What was said is never stored: not in the database, not in the logs (see app.bot)."""

import asyncio
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from loguru import logger
from pipecat.processors.aggregators.llm_context import LLMContext
from sqlalchemy import delete, select

from app.auth import current_user, now
from app.config import language_name
from app.connectors import summary_settings
from app.db import Conversation, Session, User
from app.providers import create

MAX_TRANSCRIPT = 30_000  # characters, the end of the conversation: fits any model's context
TIMEOUT = 60  # seconds: a hanging LLM must not keep the session around


def _transcript(context: LLMContext) -> str:
    """What the user and the agent said (not the instructions or tool calls)."""
    names = {"user": "User", "assistant": "Agent"}
    lines = [
        f"{names[m['role']]}: {m['content']}"
        for m in context.get_messages()
        if isinstance(m, dict) and m.get("role") in names and isinstance(m.get("content"), str) and m["content"].strip()
    ]
    return "\n".join(lines) if any(line.startswith("User:") for line in lines) else ""


async def summarise(context: LLMContext, language: str, http) -> str | None:
    """With the summary LLM set in Manage > AI connectors (not the agent's).
    None when nothing was said by the user, or the LLM gave no summary."""
    transcript = _transcript(context)
    if not transcript:
        return None
    llm = create("llm", await asyncio.to_thread(summary_settings), language, http, "")
    request = LLMContext(messages=[{"role": "user", "content": transcript[-MAX_TRANSCRIPT:]}])
    summary = await llm.run_inference(
        request,
        max_tokens=400,
        system_instruction=(
            "Summarise this conversation between a user and an AI agent in a few short sentences: "
            "what it was about, what was decided or found out, and what is still open. Refer to them as "
            f"'you' (the user) and 'the agent'. Plain text, no lists or markdown. Write in {language_name(language)}."
        ),
    )
    return summary.strip() if summary and summary.strip() else None


def save(user_id: int, agent: dict, started_at: datetime, summary: str | None):
    with Session() as db:
        db.add(Conversation(user_id=user_id, agent_id=agent.get("id"), agent_name=agent["name"],
                            started_at=started_at, ended_at=now(), summary=summary))
        db.commit()


async def summarise_and_save(context, language: str, http, user_id: int | None, agent: dict, started_at: datetime):
    """After a session. Without anything said by the user, nothing is saved."""
    if not user_id or not _transcript(context):
        return
    try:
        summary = await asyncio.wait_for(summarise(context, language, http), TIMEOUT)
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
