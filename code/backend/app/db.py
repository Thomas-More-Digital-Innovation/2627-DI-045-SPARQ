"""Database: users and their login sessions (PostgreSQL via SQLAlchemy)."""

import os
from datetime import datetime

from sqlalchemy import ForeignKey, String, create_engine, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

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


def init_db():
    """Create missing tables. No migrations yet: create_all never changes an existing table,
    so columns added later are added here (idempotent)."""
    Base.metadata.create_all(engine)
    with engine.begin() as db:
        db.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS language VARCHAR(8) NOT NULL DEFAULT 'en'"))
