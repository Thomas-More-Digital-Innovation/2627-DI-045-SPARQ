"""One conversation per user and agent, over several sessions: calling and chatting, and going back
to an agent's chat after another one, like the chats on a phone.

A call and a chat are separate sessions (different pipelines). When one ends, what was said is
kept in memory for a while (KEEP): the next session of the same user with the same agent goes on
with it. If none does, the conversation is over, and only then it is summarised (app.conversations).
Nothing is written to disk."""

import asyncio
from dataclasses import dataclass, field
from datetime import datetime

from app.turns import is_waiting, without_marker

CLOSING = 8.0  # seconds the next session waits for the previous one to close
KEEP = 10 * 60.0  # seconds a closed session waits for a next one with the same agent


@dataclass
class Conversation:
    agent_id: int | None
    started_at: datetime
    messages: list = field(default_factory=list)
    closed: asyncio.Event = field(default_factory=asyncio.Event)
    continued: asyncio.Event = field(default_factory=asyncio.Event)


_last: dict[tuple[int, int | None], Conversation] = {}  # (user id, agent id) -> their newest conversation


async def begin(user_id: int, agent_id: int | None, started_at: datetime, go_on: bool) -> Conversation:
    """The conversation of a new session; with go_on, the previous one if there is one."""
    previous = _last.get((user_id, agent_id)) if go_on else None
    conversation = Conversation(agent_id, started_at)
    _last[(user_id, agent_id)] = conversation
    if previous and previous.agent_id == agent_id:
        try:
            await asyncio.wait_for(previous.closed.wait(), CLOSING)
        except TimeoutError:
            return conversation
        if not previous.continued.is_set():
            previous.continued.set()
            conversation.started_at = previous.started_at
            conversation.messages = spoken(previous.messages)
    return conversation


async def ended(user_id: int, conversation: Conversation, messages: list) -> bool:
    """The session closed. True: the conversation is over. False: another session goes on with it."""
    conversation.messages = messages
    conversation.closed.set()
    try:
        await asyncio.wait_for(conversation.continued.wait(), KEEP)
        return False
    except TimeoutError:
        conversation.continued.set()  # too late to go on with it
        return True
    finally:
        conversation.messages = []
        if _last.get((user_id, conversation.agent_id)) is conversation:
            del _last[(user_id, conversation.agent_id)]


def spoken(messages: list) -> list:
    """What the user and the agent said, for the next session: without the turn markers (they mean
    nothing in a chat), the instructions of the old session, and the tool calls."""
    result = []
    for m in messages:
        if not isinstance(m, dict) or m.get("role") not in ("user", "assistant") or is_waiting(m):
            continue
        if isinstance(m.get("content"), str) and (text := without_marker(m["content"])):
            result.append({"role": m["role"], "content": text})
    return result
