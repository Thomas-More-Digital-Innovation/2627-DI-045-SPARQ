"""Agents: who the user talks to. Every user makes their own agents, private by default;
an admin can share their agents with chosen users.

Who may do what is decided here, never by the client:
  use (list, photo, talk):  your own agents, and those shared with you
  change or delete:         your own
  share (choose users):     your own, if you are an admin
"""

import base64
import binascii
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import or_, select

from app.auth import LanguageCode, current_user
from app.config import DEFAULT_LANGUAGE
from app.db import Agent, AgentShare, App, Connector, Session, User
from app.providers import KINDS

MAX_PHOTO = 1024 * 1024  # bytes; the frontend scales photos down to 512 px first

# Checked against the bytes themselves, not the name or type the client gives.
SIGNATURES = {b"\xff\xd8\xff": "image/jpeg", b"\x89PNG\r\n\x1a\n": "image/png"}


def _photo_type(data: bytes) -> str | None:
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return next((kind for magic, kind in SIGNATURES.items() if data.startswith(magic)), None)


def visible(user: User):
    """SQL condition: the agents this user may use."""
    shared_with_me = select(AgentShare.agent_id).where(AgentShare.user_id == user.id)
    return or_(Agent.owner_id == user.id, Agent.id.in_(shared_with_me))


def agent_for_session(user: User, agent_id) -> dict | None:
    """The agent a voice session talks as, if this user may use it (used by app.guard for /start)."""
    if not isinstance(agent_id, int) or isinstance(agent_id, bool):
        return None
    with Session() as db:
        agent = db.scalar(select(Agent).where(Agent.id == agent_id, visible(user)))
        if agent is None:
            return None
        return {
            "id": agent.id,
            "name": agent.name,
            "role": agent.role,
            "system_prompt": agent.system_prompt,
            # Only ids: the bot loads the connectors (and their keys) itself.
            "connectors": {kind: getattr(agent, f"{kind}_connector_id") for kind in KINDS},
            "models": agent.models or {},
            "language": agent.language,
            "voice": agent.voice,
            "apps": agent.apps or [],
        }


def _public(user: User, agent: Agent) -> dict:
    mine = agent.owner_id == user.id
    return {
        "id": agent.id,
        "name": agent.name,
        "role": agent.role,
        "mine": mine,  # yours: you may change and delete it
        "can_share": mine and user.is_admin,
        # Who sees it: for the owner the chosen users; for the others, who shared it.
        "shared_with": [s.user_id for s in agent.shares] if mine else None,
        "shared_by": None if mine or agent.owner is None else agent.owner.first_name,
        # Only for the owner: the prompt of a shared agent is the owner's business.
        "system_prompt": agent.system_prompt if mine else None,
        # Only for the owner: the chosen connector per kind (None: the default).
        "connectors": {kind: getattr(agent, f"{kind}_connector_id") for kind in KINDS} if mine else None,
        "models": (agent.models or {}) if mine else None,
        "language": agent.language,
        "voice": agent.voice if mine else None,
        "apps": agent.apps or [],  # for everyone: which apps to connect to use it fully
        # The version makes browsers fetch a changed photo instead of their cached copy.
        "photo_url": f"/api/agents/{agent.id}/photo?v={int(agent.updated_at.timestamp())}" if agent.photo_type else None,
    }


router = APIRouter(prefix="/api/agents")


@router.get("")
def list_agents(user: User = Depends(current_user)):
    with Session() as db:
        # Own agents first, then those shared with you.
        agents = db.scalars(select(Agent).where(visible(user)).order_by(Agent.owner_id != user.id, Agent.name))
        return [_public(user, a) for a in agents]


@router.get("/{agent_id}/photo")
def photo(agent_id: int, user: User = Depends(current_user)):
    with Session() as db:
        agent = db.scalar(select(Agent).where(Agent.id == agent_id, visible(user)))
        if agent is None or agent.photo is None:
            raise HTTPException(404, "No photo")
        return Response(agent.photo, media_type=agent.photo_type, headers={"Cache-Control": "private, max-age=31536000"})


Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Role = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]  # "" clears it
Model = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class AgentChanges(BaseModel):
    name: Annotated[Text, StringConstraints(max_length=60)] | None = None
    role: Role | None = None
    system_prompt: Annotated[Text, StringConstraints(max_length=4000)] | None = None
    # A data URL ("data:image/png;base64,...") to set the photo, "" to remove it.
    photo: str | None = None
    # Per kind (llm, stt, tts) a connector id, or None for the default. Kinds left out stay.
    connectors: dict[str, int | None] | None = None
    # Per kind one of the connector's allowed models ("" = its first). Replaces all when given.
    models: dict[str, Model] | None = None
    language: LanguageCode | None = None
    voice: Model | None = None  # one of the TTS connector's voices; "" = the default
    apps: list[int] | None = Field(None, max_length=100)  # app connectors it may use; replaces all


class NewAgent(BaseModel):
    """A new agent is always the creator's own, and private: sharing comes after."""

    name: Annotated[Text, StringConstraints(max_length=60)]
    role: Role | None = None
    system_prompt: Annotated[Text, StringConstraints(max_length=4000)]
    photo: str | None = None
    connectors: dict[str, int | None] | None = None
    models: dict[str, Model] | None = None
    language: LanguageCode = DEFAULT_LANGUAGE
    voice: Model | None = None
    apps: list[int] | None = Field(None, max_length=100)


def _set_photo(agent: Agent, data_url: str | None):
    if data_url is None:
        return
    if data_url == "":
        agent.photo = agent.photo_type = None
        return
    try:
        data = base64.b64decode(data_url.partition(",")[2], validate=True)
    except binascii.Error:
        raise HTTPException(422, "Photo is not valid base64") from None
    kind = _photo_type(data)
    if kind is None or len(data) > MAX_PHOTO:
        raise HTTPException(422, "Photo must be a JPEG, PNG or WebP of at most 1 MB")
    agent.photo, agent.photo_type = data, kind


def _set_connectors(db, agent: Agent, chosen: dict[str, int | None] | None):
    for kind, connector_id in (chosen or {}).items():
        if kind not in KINDS:
            raise HTTPException(422, f"Connector kinds: {', '.join(KINDS)}")
        if connector_id is not None and db.scalar(
            select(Connector.id).where(Connector.id == connector_id, Connector.kind == kind)
        ) is None:
            raise HTTPException(422, f"Unknown {kind.upper()} connector")
        setattr(agent, f"{kind}_connector_id", connector_id)


def _set_apps(db, agent: Agent, app_ids: list[int] | None):
    if app_ids is None:
        return
    wanted = sorted(set(app_ids))
    if len(db.scalars(select(App.id).where(App.id.in_(wanted))).all()) != len(wanted):
        raise HTTPException(422, "Unknown app")
    agent.apps = wanted or None


def _connector(db, agent: Agent, kind: str) -> Connector | None:
    """The agent's connector of this kind, else the default."""
    connector_id = getattr(agent, f"{kind}_connector_id")
    if connector_id:
        return db.get(Connector, connector_id)
    return db.scalar(select(Connector).where(Connector.kind == kind, Connector.is_default))


def _set_models_and_voice(db, agent: Agent, models: dict | None, voice: str | None):
    """After _set_connectors: only what the chosen connectors allow."""
    if models is not None:
        chosen = {kind: model for kind, model in models.items() if model}
        for kind, model in chosen.items():
            connector = _connector(db, agent, kind) if kind in KINDS else None
            if connector is None or model not in (connector.models or []):
                raise HTTPException(422, f"Model {model} is not allowed for {kind}")
        agent.models = chosen or None
    if voice is not None:
        connector = _connector(db, agent, "tts")
        if voice and (connector is None or voice not in (connector.voices or [])):
            raise HTTPException(422, f"Voice {voice} is not allowed")
        agent.voice = voice or None


@router.post("", status_code=201)
def create_agent(body: NewAgent, user: User = Depends(current_user)):
    agent = Agent(owner_id=user.id, name=body.name, role=body.role or None, system_prompt=body.system_prompt,
                  language=body.language)
    _set_photo(agent, body.photo)
    with Session() as db:
        _set_connectors(db, agent, body.connectors)
        _set_models_and_voice(db, agent, body.models, body.voice)
        _set_apps(db, agent, body.apps)
        db.add(agent)
        db.commit()
        db.refresh(agent)
        return _public(user, agent)


def _own(db, user: User, agent_id: int) -> Agent:
    agent = db.scalar(select(Agent).where(Agent.id == agent_id, visible(user)))
    if agent is None:
        raise HTTPException(404, "Agent not found")
    if agent.owner_id != user.id:
        raise HTTPException(403, "Only the owner can change this agent")
    return agent


@router.patch("/{agent_id}")
def change_agent(agent_id: int, changes: AgentChanges, user: User = Depends(current_user)):
    with Session() as db:
        agent = _own(db, user, agent_id)
        for field in ("name", "system_prompt"):
            if (value := getattr(changes, field)) is not None:
                setattr(agent, field, value)
        if changes.role is not None:
            agent.role = changes.role or None
        _set_photo(agent, changes.photo)
        _set_connectors(db, agent, changes.connectors)
        if changes.language is not None:
            agent.language = changes.language
        _set_models_and_voice(db, agent, changes.models, changes.voice)
        _set_apps(db, agent, changes.apps)
        agent.updated_at = datetime.now()  # also when only the photo changed: new photo URL
        db.commit()
        db.refresh(agent)
        return _public(user, agent)


@router.delete("/{agent_id}", status_code=204)
def delete_agent(agent_id: int, user: User = Depends(current_user)):
    with Session() as db:
        db.delete(_own(db, user, agent_id))
        db.commit()


class Shares(BaseModel):
    user_ids: list[int] = Field(max_length=10_000)  # everyone who may talk to it; [] = private


@router.put("/{agent_id}/shares")
def share_agent(agent_id: int, body: Shares, user: User = Depends(current_user)):
    """Replaces who the agent is shared with. Admins only, and only their own agents."""
    if not user.is_admin:
        raise HTTPException(403, "Only admins share agents")
    with Session() as db:
        agent = _own(db, user, agent_id)
        wanted = set(body.user_ids) - {user.id}
        existing = set(db.scalars(select(User.id).where(User.id.in_(wanted))))
        if wanted - existing:
            raise HTTPException(422, "Unknown user")
        # Only the difference: keep existing rows, drop the unwanted, add the new.
        current = {share.user_id: share for share in agent.shares}
        agent.shares = [share for uid, share in current.items() if uid in wanted] + [
            AgentShare(agent_id=agent.id, user_id=uid) for uid in sorted(wanted - current.keys())
        ]
        db.commit()
        db.refresh(agent)
        return _public(user, agent)
