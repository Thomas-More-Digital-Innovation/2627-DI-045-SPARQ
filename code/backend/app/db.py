"""Database: users, their login sessions, agents and AI connectors (PostgreSQL via SQLAlchemy)."""

import os
from datetime import date, datetime

from sqlalchemy import JSON, BigInteger, ForeignKey, Index, LargeBinary, String, Text, create_engine, func, inspect, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker

engine = create_engine(
    os.getenv("DATABASE_URL", "postgresql+psycopg://sparq:sparq@localhost:5432/sparq"),
    pool_pre_ping=True,
)
Session = sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)  # stored lowercase
    password_hash: Mapped[str] = mapped_column(String(255))
    first_name: Mapped[str] = mapped_column(String(100))
    last_name: Mapped[str] = mapped_column(String(100))
    is_admin: Mapped[bool] = mapped_column(default=False)
    language: Mapped[str] = mapped_column(String(8), server_default="en")  # one of config.LANGUAGES
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    def public(self) -> dict:
        """What the frontend and the bot may see: never the password hash."""
        return {
            "email": self.email,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "is_admin": self.is_admin,
            "language": self.language,
        }


class LoginSession(Base):
    __tablename__ = "login_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)  # sha256 of the cookie
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime]


class Connector(Base):
    """An AI service (LLM, STT or TTS) set up by an admin: a provider from app.providers
    with its URL and API key, and the models (and TTS voices) agents may choose from. Agents choose one per kind; agents that do not
    choose (or whose connector was deleted) use the kind's default."""

    __tablename__ = "connectors"
    __table_args__ = (Index("one_default_per_kind", "kind", unique=True, postgresql_where=text("is_default")),)

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(3))  # llm, stt or tts
    provider: Mapped[str] = mapped_column(String(40))  # a key of providers.PROVIDERS[kind]
    name: Mapped[str] = mapped_column(String(60))
    url: Mapped[str | None] = mapped_column(String(500))
    models: Mapped[list | None] = mapped_column(JSON)  # allowed models; the first is the default
    voices: Mapped[list | None] = mapped_column(JSON)  # TTS: allowed voices
    secret: Mapped[bytes | None] = mapped_column(LargeBinary)  # the API key, encrypted (app.connectors)
    key_expires_on: Mapped[date | None]  # when the API key stops working, if the admin knows (app.expiry)
    is_default: Mapped[bool] = mapped_column(default=False)


class App(Base):
    """An app connector: a ready-made integration (kind ics, trello: app.integrations) or an
    MCP server by URL (kind mcp), whose tools agents can use. Each user logs in
    with their own account (auth "oauth" or "token"), or none is needed ("none").
    access "read": only tools that say they only read; "write": all, then confirm: whether
    the agent must ask the user first (app.app_tools)."""

    __tablename__ = "apps"

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), server_default="mcp")
    name: Mapped[str] = mapped_column(String(60))
    url: Mapped[str | None] = mapped_column(String(500))  # MCP only
    admin_key: Mapped[bytes | None] = mapped_column(LargeBinary)  # e.g. Trello's API key, encrypted
    auth: Mapped[str] = mapped_column(String(10))  # none, oauth, token (each user) or shared
    shared_token: Mapped[bytes | None] = mapped_column(LargeBinary)  # auth shared: the admin's, encrypted
    access: Mapped[str] = mapped_column(String(10), default="read")  # read or write
    confirm: Mapped[bool] = mapped_column(default=True)
    # OAuth client of Sparq at this server: registered automatically, or set by the admin.
    client_id: Mapped[str | None] = mapped_column(String(500))
    client_secret: Mapped[bytes | None] = mapped_column(LargeBinary)  # encrypted (app.vault)
    # When the admin's key, shared token or client secret stops working, if known (app.expiry).
    key_expires_on: Mapped[date | None]


class AppLogin(Base):
    """One user's login at one app: their token(s), encrypted (app.vault)."""

    __tablename__ = "app_logins"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    app_id: Mapped[int] = mapped_column(ForeignKey("apps.id", ondelete="CASCADE"), primary_key=True)
    secret: Mapped[bytes] = mapped_column(LargeBinary)  # JSON: access/refresh token, expiry, token URL
    expires_on: Mapped[date | None]  # a token the user entered: when it stops working, if they know (app.expiry)


class Usage(Base):
    """What was used on one day, added up (app.usage): no users, no conversations."""

    __tablename__ = "usage"

    day: Mapped[date] = mapped_column(primary_key=True)
    # Whose it was; 0: nobody's, or counted before this column. No foreign key: when a user is
    # deleted, the totals stay.
    user_id: Mapped[int] = mapped_column(primary_key=True, server_default="0")
    kind: Mapped[str] = mapped_column(String(10), primary_key=True)  # llm, summary, stt, tts, call or chat
    provider: Mapped[str] = mapped_column(String(40), primary_key=True)  # "" for call and chat
    model: Mapped[str] = mapped_column(String(200), primary_key=True)
    input_tokens: Mapped[int] = mapped_column(BigInteger, default=0)  # including cached_tokens
    cached_tokens: Mapped[int] = mapped_column(BigInteger, default=0)
    output_tokens: Mapped[int] = mapped_column(BigInteger, default=0)
    amount: Mapped[float] = mapped_column(default=0)  # stt, call: seconds; tts: characters; chat: messages


class Setting(Base):
    """App-wide settings by key, e.g. "summary": which LLM connector and model summarise."""

    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON)


class Conversation(Base):
    """A finished conversation: only who, with which agent, when, and a summary.
    What was said is never stored (app.bot summarises it, then forgets it)."""

    __tablename__ = "conversations"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    agent_id: Mapped[int | None] = mapped_column(ForeignKey("agents.id", ondelete="SET NULL"))
    agent_name: Mapped[str] = mapped_column(String(60))  # kept when the agent is deleted
    started_at: Mapped[datetime]
    ended_at: Mapped[datetime]
    summary: Mapped[str | None] = mapped_column(Text)  # None: summarising failed


def _connector_column():
    return mapped_column(ForeignKey("connectors.id", ondelete="SET NULL"))


class Agent(Base):
    """Someone to talk to: a name, a photo and a system prompt. Private to its owner, unless
    the owner is an admin who shared it with chosen users (AgentShare).
    Deleting a user deletes their agents, and their shares, too."""

    __tablename__ = "agents"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Always set (init_db gives older agents without one to an admin).
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    role: Mapped[str | None] = mapped_column(String(80))  # job title, e.g. "Career coach"
    system_prompt: Mapped[str] = mapped_column(Text)
    photo: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)  # loaded only when served
    photo_type: Mapped[str | None] = mapped_column(String(20))
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    # None: the default connector of that kind.
    llm_connector_id: Mapped[int | None] = _connector_column()
    stt_connector_id: Mapped[int | None] = _connector_column()
    tts_connector_id: Mapped[int | None] = _connector_column()
    models: Mapped[dict | None] = mapped_column(JSON)  # kind -> one of its connector's models
    language: Mapped[str] = mapped_column(String(8), server_default="en")  # what it speaks and hears
    voice: Mapped[str | None] = mapped_column(String(200))  # one of the TTS connector's voices
    apps: Mapped[list | None] = mapped_column(JSON)  # ids of the app connectors it may use

    owner: Mapped[User | None] = relationship(lazy="joined")
    shares: Mapped[list["AgentShare"]] = relationship(lazy="selectin", cascade="all, delete-orphan")


class AgentShare(Base):
    """An agent shared with one user: they may talk to it, not change it."""

    __tablename__ = "agent_shares"

    agent_id: Mapped[int] = mapped_column(ForeignKey("agents.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)


def init_db() -> bool:
    """Create missing tables. No migrations yet: create_all never changes an existing table,
    so columns added later are added here (idempotent).
    Returns whether the connectors table is new (then app.connectors seeds it)."""
    new_connectors = not inspect(engine).has_table("connectors")
    Base.metadata.create_all(engine)
    with engine.begin() as db:
        db.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS language VARCHAR(8) NOT NULL DEFAULT 'en'"))
        db.execute(text("ALTER TABLE agents ADD COLUMN IF NOT EXISTS role VARCHAR(80)"))
        db.execute(text("ALTER TABLE agents ADD COLUMN IF NOT EXISTS models JSON"))
        db.execute(text("ALTER TABLE connectors ADD COLUMN IF NOT EXISTS models JSON"))
        if not db.scalar(text(
            "SELECT 1 FROM information_schema.columns WHERE table_name = 'usage' AND column_name = 'user_id'"
        )):  # usage was counted per day only: now per user too
            db.execute(text("ALTER TABLE usage ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0"))
            db.execute(text("ALTER TABLE usage DROP CONSTRAINT usage_pkey"))
            db.execute(text("ALTER TABLE usage ADD PRIMARY KEY (day, user_id, kind, provider, model)"))
        db.execute(text("ALTER TABLE agents DROP COLUMN IF EXISTS voices"))  # now one voice
        db.execute(text("ALTER TABLE agents ADD COLUMN IF NOT EXISTS voice VARCHAR(200)"))
        db.execute(text("ALTER TABLE agents ADD COLUMN IF NOT EXISTS apps JSON"))
        db.execute(text("ALTER TABLE apps ADD COLUMN IF NOT EXISTS kind VARCHAR(20) NOT NULL DEFAULT 'mcp'"))
        db.execute(text("ALTER TABLE apps ADD COLUMN IF NOT EXISTS admin_key BYTEA"))
        db.execute(text("ALTER TABLE apps ADD COLUMN IF NOT EXISTS shared_token BYTEA"))
        db.execute(text("ALTER TABLE apps ALTER COLUMN url DROP NOT NULL"))
        db.execute(text("ALTER TABLE connectors ADD COLUMN IF NOT EXISTS key_expires_on DATE"))
        db.execute(text("ALTER TABLE apps ADD COLUMN IF NOT EXISTS key_expires_on DATE"))
        db.execute(text("ALTER TABLE app_logins ADD COLUMN IF NOT EXISTS expires_on DATE"))
        if not db.scalar(text(
            "SELECT 1 FROM information_schema.columns WHERE table_name = 'agents' AND column_name = 'language'"
        )):
            # Agents used to speak the user's language: they keep their owner's.
            db.execute(text("ALTER TABLE agents ADD COLUMN language VARCHAR(8) NOT NULL DEFAULT 'en'"))
            db.execute(text("UPDATE agents a SET language = u.language FROM users u WHERE u.id = a.owner_id"))
        # A voice per language became a list of allowed voices (chosen per agent).
        db.execute(text(
            "UPDATE connectors SET voices = (SELECT json_agg(value) FROM json_each_text(voices)) "
            "WHERE json_typeof(voices) = 'object'"
        ))
        # One model per connector became a list of allowed models.
        db.execute(text("""
            DO $$ BEGIN
              IF EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_name = 'connectors' AND column_name = 'model') THEN
                UPDATE connectors SET models = json_build_array(model) WHERE model IS NOT NULL;
                ALTER TABLE connectors DROP COLUMN model;
              END IF;
            END $$;
        """))
        for kind in ("llm", "stt", "tts"):
            db.execute(text(
                f"ALTER TABLE agents ADD COLUMN IF NOT EXISTS {kind}_connector_id INTEGER "
                "REFERENCES connectors(id) ON DELETE SET NULL"
            ))
        db.execute(text(
            "UPDATE agents SET owner_id = (SELECT id FROM users WHERE is_admin ORDER BY id LIMIT 1) "
            "WHERE owner_id IS NULL"
        ))
        # Agents once shared with the whole organisation: now shared with every user.
        db.execute(text("""
            DO $$ BEGIN
              IF EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_name = 'agents' AND column_name = 'shared') THEN
                INSERT INTO agent_shares (agent_id, user_id)
                  SELECT a.id, u.id FROM agents a CROSS JOIN users u
                  WHERE a.shared AND u.id <> a.owner_id
                  ON CONFLICT DO NOTHING;
                ALTER TABLE agents DROP COLUMN shared;
              END IF;
            END $$;
        """))
    return new_connectors
