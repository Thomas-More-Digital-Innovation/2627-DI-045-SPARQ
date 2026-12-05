"""Login with email and password.

The session token lives in an HttpOnly cookie; the database only stores its hash.
app.guard protects every other route.
"""

import hashlib
import os
import secrets
import threading
from datetime import UTC, datetime, timedelta
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import AfterValidator, BaseModel, Field, StringConstraints
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.config import DEFAULT_LANGUAGE, LANGUAGES
from app.db import LoginSession, Session, User

COOKIE = "sparq_session"
SESSION_DAYS = 7
# Set to true when served over HTTPS, so the cookie is never sent in plain text.
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"

hasher = PasswordHasher()
# Verified when the email is unknown, so a wrong email takes as long as a wrong password.
DUMMY_HASH = hasher.hash(secrets.token_hex(16))


MIN_PASSWORD = 12


def hash_password(password: str) -> str:
    return hasher.hash(password)


def now() -> datetime:
    """UTC without tzinfo, as stored: no shifts when daylight saving time changes."""
    return datetime.now(UTC).replace(tzinfo=None)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def user_from_token(token: str | None) -> User | None:
    if not token:
        return None
    with Session() as db:
        return db.scalar(
            select(User)
            .join(LoginSession, LoginSession.user_id == User.id)
            .where(LoginSession.token_hash == _token_hash(token))
            .where(LoginSession.expires_at > now())
        )


def current_user(sparq_session: str | None = Cookie(None)) -> User:
    """FastAPI dependency: the logged-in user, else 401."""
    user = user_from_token(sparq_session)
    if user is None:
        raise HTTPException(401, "Not logged in")
    return user


# --- Users ----------------------------------------------------------------------


def _known_language(code: str) -> str:
    if code not in LANGUAGES:
        raise ValueError(f"must be one of: {', '.join(LANGUAGES)}")
    return code


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
LanguageCode = Annotated[str, AfterValidator(_known_language)]


class Profile(BaseModel):
    """What can change about a user after creation (by themselves or an admin)."""

    first_name: Name | None = None
    last_name: Name | None = None
    language: LanguageCode | None = None


def create_user(email: str, password: str, first_name: str, last_name: str,
                is_admin: bool = False, language: str = DEFAULT_LANGUAGE) -> User:
    """Raises ValueError when the input is not valid or the email is taken."""
    email = email.strip().lower()
    if "@" not in email or len(email) > 254:
        raise ValueError("Not a valid email address")
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"Password must be at least {MIN_PASSWORD} characters")
    with Session() as db:
        if db.scalar(select(User).where(User.email == email)):
            raise ValueError(f"{email} already exists")
        user = User(email=email, password_hash=hash_password(password), first_name=first_name,
                    last_name=last_name, is_admin=is_admin, language=_known_language(language))
        db.add(user)
        try:
            db.commit()
        except IntegrityError:  # created at the same moment by another request
            raise ValueError(f"{email} already exists") from None
        return user


def update_user(user_id: int, changes: BaseModel) -> dict:
    with Session() as db:
        user = db.get(User, user_id)
        if user is None:
            raise HTTPException(404, "User not found")
        for field, value in changes.model_dump(exclude_none=True).items():
            setattr(user, field, value)
        db.commit()
        return user.public()


# --- Routes -------------------------------------------------------------------

router = APIRouter(prefix="/auth")


class LoginRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=1024)  # bounds the hashing work per request


# Failed logins per email (in memory, per process): slows down password guessing.
MAX_FAILURES, LOCKOUT, MAX_TRACKED = 5, timedelta(minutes=15), 10_000
failures: dict[str, list[datetime]] = {}
failures_lock = threading.Lock()  # login runs in a thread pool


def _recent_failures(email: str) -> list[datetime]:
    with failures_lock:
        return [t for t in failures.get(email, []) if t > now() - LOCKOUT]


def _record_failure(email: str):
    with failures_lock:
        if len(failures) >= MAX_TRACKED:
            # Bound memory, but never forget an email that is locked: spraying made-up
            # emails must not lift someone else's lockout.
            for key in [k for k, v in failures.items() if len(v) < MAX_FAILURES]:
                del failures[key]
        failures[email] = [t for t in failures.get(email, []) if t > now() - LOCKOUT] + [now()]


@router.post("/login")
def login(body: LoginRequest, response: Response):
    email = body.email.strip().lower()
    if len(_recent_failures(email)) >= MAX_FAILURES:
        raise HTTPException(429, "Too many attempts, try again in 15 minutes")

    with Session() as db:
        user = db.scalar(select(User).where(User.email == email))
        try:
            hasher.verify(user.password_hash if user else DUMMY_HASH, body.password)
        except VerificationError:
            user = None
        if user is None:
            _record_failure(email)
            raise HTTPException(401, "Wrong email or password")
        with failures_lock:
            failures.pop(email, None)

        token = secrets.token_urlsafe(32)
        expires = now() + timedelta(days=SESSION_DAYS)
        db.execute(delete(LoginSession).where(LoginSession.expires_at <= now()))
        db.add(LoginSession(token_hash=_token_hash(token), user_id=user.id, expires_at=expires))
        db.commit()

    response.set_cookie(
        COOKIE,
        token,
        max_age=SESSION_DAYS * 86400,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
    )
    return user.public()


@router.post("/logout")
def logout(response: Response, sparq_session: str | None = Cookie(None)):
    if sparq_session:
        with Session() as db:
            db.execute(delete(LoginSession).where(LoginSession.token_hash == _token_hash(sparq_session)))
            db.commit()
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return user.public()


@router.patch("/me")
def update_me(changes: Profile, user: User = Depends(current_user)):
    """Users change their own name and language (not email, password or admin)."""
    return update_user(user.id, changes)
