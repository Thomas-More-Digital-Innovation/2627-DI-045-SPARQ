"""AI connectors: the LLM, STT and TTS services admins set up (with their API keys), and
that agents choose from. Which providers exist, and how they are built: app.providers.

API keys are stored encrypted with CONNECTOR_SECRET (.env), and never sent back: the
admin screen only learns whether a key is set. Everyone logged in sees the connectors'
names (to choose one for an agent); only admins see and change the rest.
"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select, update

from app.admin import require_admin
from app.auth import current_user
from app.db import Connector, Session, Setting
from app.providers import KINDS, PROVIDERS, Settings, catalog
from app.vault import decrypt, encrypt


def _api_key(connector: Connector) -> str | None:
    return decrypt(connector.secret, f"The API key of {connector.name}") if connector.secret else None


def seed_local():
    """A new database starts with the local AI of docker-compose.ai.yml as the defaults.
    Only once (app.db.init_db tells): admins may delete them."""
    with Session() as db:
        for kind, provider in (("stt", "whisper"), ("llm", "ollama"), ("tts", "piper")):
            p = PROVIDERS[kind][provider]
            db.add(Connector(kind=kind, provider=provider, name=p.label, url=p.default_url,
                             models=[p.default_model] if p.default_model else None,
                             voices=list(p.voices.values()) if p.voices else None, is_default=True))
        db.commit()


def session_settings(agent: dict, language: str, kinds: tuple[str, ...] = KINDS) -> dict[str, Settings]:
    """For the bot: per kind the agent's connector (or the default) with its API key, and
    the model and voice the agent chose, if the connector still allows them."""
    ids, models = agent.get("connectors") or {}, agent.get("models") or {}
    settings = {}
    with Session() as db:
        for kind in kinds:
            chosen = ids.get(kind)
            connector = (db.get(Connector, chosen) if chosen else None) or db.scalar(
                select(Connector).where(Connector.kind == kind).order_by(Connector.is_default.desc(), Connector.id)
            )
            if connector is None or connector.kind != kind:
                raise ValueError(f"No {kind.upper()} connector: an admin sets one up in Manage")
            settings[kind] = Settings(connector.provider, _api_key(connector), connector.url, pick_model(connector, models.get(kind)),
                                      pick_voice(connector, agent.get("voice"), language))
    return settings


def missing_kinds(kinds: tuple[str, ...] = KINDS) -> list[str]:
    """Which of these kinds have no connector: a session that needs them can't run then."""
    with Session() as db:
        present = set(db.scalars(select(Connector.kind).distinct()))
    return [kind for kind in kinds if kind not in present]


def summary_settings() -> Settings:
    """The LLM that summarises conversations: the one set by an admin, else the default LLM.
    Its model is fixed here: agents do not choose it."""
    with Session() as db:
        chosen = db.get(Setting, "summary")
        value = chosen.value if chosen else {}
        connector = (db.get(Connector, value.get("connector_id")) if value.get("connector_id") else None) or db.scalar(
            select(Connector).where(Connector.kind == "llm").order_by(Connector.is_default.desc(), Connector.id)
        )
        if connector is None or connector.kind != "llm":
            raise ValueError("No LLM connector to summarise with")
        return Settings(connector.provider, _api_key(connector), connector.url, pick_model(connector, value.get("model")), None)


def pick_model(connector: Connector, wanted: str | None) -> str | None:
    """None: the provider's default (app.providers)."""
    allowed = connector.models or []
    return wanted if wanted in allowed else next(iter(allowed), None)


def pick_voice(connector: Connector, wanted: str | None, language: str) -> str | None:
    """The agent's voice; else the provider's voice for the language; else the first allowed."""
    if connector.kind != "tts":
        return None
    allowed = connector.voices or []
    default = (PROVIDERS["tts"][connector.provider].voices or {}).get(language)
    if wanted in allowed:
        return wanted
    if default and (default in allowed or not allowed):
        return default
    return next(iter(allowed), None)


# --- Routes -------------------------------------------------------------------------


def _admin_row(c: Connector) -> dict:
    return {
        "id": c.id, "kind": c.kind, "provider": c.provider, "name": c.name, "url": c.url,
        "models": c.models or [], "voices": c.voices or [], "is_default": c.is_default,
        "has_key": c.secret is not None,  # never the key itself
        "key_expires_on": c.key_expires_on,
    }


Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class ConnectorChanges(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)] | None = None
    url: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None  # "" clears
    models: list[Short] | None = Field(None, max_length=50)  # allowed for agents; the first is the default
    voices: list[Short] | None = Field(None, max_length=100)  # TTS: allowed for agents
    api_key: str | None = Field(None, max_length=4096)  # empty or left out: keep the current key
    key_expires_on: date | None = None  # when the key stops working; null clears, left out: keep
    is_default: bool | None = None


class NewConnector(ConnectorChanges):
    kind: str
    provider: str
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


def _apply(db, connector: Connector, changes: ConnectorChanges):
    """Validates against the provider's catalog entry, then stores the changes."""
    p = PROVIDERS[connector.kind][connector.provider]
    api_key = (changes.api_key or "").strip()
    # The stored key goes to this URL: a new URL needs the key again, so nobody can send
    # a key they never saw to a server of their own.
    if changes.url is not None and (changes.url or None) != connector.url and connector.secret and not api_key:
        raise HTTPException(422, "Enter the API key again when changing the URL")
    if changes.name is not None:
        connector.name = changes.name
    if changes.url is not None:
        connector.url = changes.url or None
    if changes.models is not None:
        connector.models = list(dict.fromkeys(m for m in changes.models if m)) or None
    if changes.voices is not None:
        if connector.kind != "tts":
            raise HTTPException(422, "Voices are for TTS")
        connector.voices = list(dict.fromkeys(v for v in changes.voices if v)) or None
    if api_key:
        connector.secret = encrypt(api_key)
    if "key_expires_on" in changes.model_fields_set:
        connector.key_expires_on = changes.key_expires_on

    # The URL is the admin's choice (local servers included): admins are trusted with it.
    if not p.url:
        connector.url = None
    elif connector.url and not connector.url.startswith(("http://", "https://")):
        raise HTTPException(422, "The URL must start with http:// or https://")
    elif p.url_required and not (connector.url or p.default_url):
        raise HTTPException(422, "This provider needs a URL")
    if not p.model:
        connector.models = None
    if p.key and connector.secret is None:
        raise HTTPException(422, "This provider needs an API key")
    if not p.key:
        connector.key_expires_on = None  # no key, nothing to expire
    if connector.kind == "tts" and p.voices is None and not connector.voices:
        raise HTTPException(422, "Set at least one voice")

    first = db.scalar(select(Connector.id).where(Connector.kind == connector.kind, Connector.id != connector.id).limit(1)) is None
    if changes.is_default or first:
        db.execute(update(Connector).where(Connector.kind == connector.kind).values(is_default=False))
        connector.is_default = True


router = APIRouter()
admin = APIRouter(prefix="/admin/connectors", dependencies=[Depends(require_admin)])


@router.get("/api/connectors")
def names(_=Depends(current_user)):
    """For the agent form: what can be chosen, per kind, and whether a model can be set."""
    with Session() as db:
        rows = db.scalars(select(Connector).order_by(Connector.kind, Connector.is_default.desc(), Connector.name))
        return [
            {"id": c.id, "kind": c.kind, "name": c.name, "is_default": c.is_default,
             "models": c.models or [], "voices": c.voices or []}
            for c in rows
        ]


@admin.get("/providers")
def providers():
    return {"providers": catalog()}


class SummaryChoice(BaseModel):
    connector_id: int | None = None  # None: the default LLM
    model: Short | None = None  # one of the connector's models; None: its first


@admin.get("/summary")
def get_summary():
    with Session() as db:
        chosen = db.get(Setting, "summary")
        return chosen.value if chosen else {"connector_id": None, "model": None}


@admin.put("/summary")
def set_summary(choice: SummaryChoice):
    with Session() as db:
        if choice.connector_id is not None:
            connector = db.get(Connector, choice.connector_id)
            if connector is None or connector.kind != "llm":
                raise HTTPException(422, "Choose an LLM connector")
            if choice.model and choice.model not in (connector.models or []):
                raise HTTPException(422, "Choose one of the connector's models")
        elif choice.model:
            raise HTTPException(422, "Choose a connector to choose a model")
        value = {"connector_id": choice.connector_id, "model": choice.model or None}
        db.merge(Setting(key="summary", value=value))
        db.commit()
        return value


@admin.get("")
def list_connectors():
    with Session() as db:
        return [_admin_row(c) for c in db.scalars(select(Connector).order_by(Connector.kind, Connector.name))]


@admin.post("", status_code=201)
def create_connector(body: NewConnector):
    if body.provider not in PROVIDERS.get(body.kind, {}):
        raise HTTPException(422, "Unknown kind or provider")
    with Session() as db:
        connector = Connector(kind=body.kind, provider=body.provider, name=body.name)
        db.add(connector)
        db.flush()  # an id, so _apply can tell it apart from the others
        _apply(db, connector, body)
        db.commit()
        return _admin_row(connector)


def _get(db, connector_id: int) -> Connector:
    connector = db.get(Connector, connector_id)
    if connector is None:
        raise HTTPException(404, "Connector not found")
    return connector


@admin.patch("/{connector_id}")
def change_connector(connector_id: int, changes: ConnectorChanges):
    with Session() as db:
        connector = _get(db, connector_id)
        if changes.is_default is False and connector.is_default:
            raise HTTPException(409, "Make another connector the default instead")
        _apply(db, connector, changes)
        db.commit()
        return _admin_row(connector)


@admin.delete("/{connector_id}", status_code=204)
def delete_connector(connector_id: int):
    """Agents that used it fall back to the default (ON DELETE SET NULL). Deleting the default
    makes the oldest other connector of its kind the default."""
    with Session() as db:
        connector = _get(db, connector_id)
        db.delete(connector)
        db.flush()
        if connector.is_default and (
            successor := db.scalar(select(Connector).where(Connector.kind == connector.kind).order_by(Connector.id))
        ):
            successor.is_default = True
        db.commit()


router.include_router(admin)
