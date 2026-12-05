"""Database: users, their login sessions and agents (PostgreSQL via SQLAlchemy)."""

import os
from datetime import datetime

from sqlalchemy import ForeignKey, LargeBinary, String, Text, create_engine, func, text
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

    owner: Mapped[User | None] = relationship(lazy="joined")
    shares: Mapped[list["AgentShare"]] = relationship(lazy="selectin", cascade="all, delete-orphan")


class AgentShare(Base):
    """An agent shared with one user: they may talk to it, not change it."""

    __tablename__ = "agent_shares"

    agent_id: Mapped[int] = mapped_column(ForeignKey("agents.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)


def init_db():
    """Create missing tables. No migrations yet: create_all never changes an existing table,
    so columns added later are added here (idempotent)."""
    Base.metadata.create_all(engine)
    with engine.begin() as db:
        db.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS language VARCHAR(8) NOT NULL DEFAULT 'en'"))
        db.execute(text("ALTER TABLE agents ADD COLUMN IF NOT EXISTS role VARCHAR(80)"))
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
