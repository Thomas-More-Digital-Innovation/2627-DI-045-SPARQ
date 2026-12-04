"""Login with email and password.

The session token lives in an HttpOnly cookie; the database only stores its hash.
RequireLogin guards every other route and adds the user to the bot's session.
"""

import hashlib
import json
import os
import re
import secrets
import threading
from datetime import UTC, datetime, timedelta
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Cookie, HTTPException, Response
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import delete, select
from starlette.concurrency import run_in_threadpool
from starlette.requests import HTTPConnection, Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.config import LANGUAGES
from app.db import LoginSession, Session, User

COOKIE = "sparq_session"
SESSION_DAYS = 7
# Set to true when served over HTTPS, so the cookie is never sent in plain text.
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"

hasher = PasswordHasher()
# Verified when the email is unknown, so a wrong email takes as long as a wrong password.
DUMMY_HASH = hasher.hash(secrets.token_hex(16))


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


# --- Routes -------------------------------------------------------------------

router = APIRouter(prefix="/auth")


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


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
def me(sparq_session: str | None = Cookie(None)):
    user = user_from_token(sparq_session)
    if user is None:
        raise HTTPException(401, "Not logged in")
    return user.public()


class SettingsRequest(BaseModel):
    """What users may change about themselves (not email, password or admin)."""

    first_name: Name | None = None
    last_name: Name | None = None
    language: str | None = None


@router.patch("/me")
def update_me(body: SettingsRequest, sparq_session: str | None = Cookie(None)):
    user = user_from_token(sparq_session)
    if user is None:
        raise HTTPException(401, "Not logged in")
    if body.language is not None and body.language not in LANGUAGES:
        raise HTTPException(422, f"language must be one of: {', '.join(LANGUAGES)}")
    with Session() as db:
        user = db.merge(user)
        for field, value in body.model_dump(exclude_none=True).items():
            setattr(user, field, value)
        db.commit()
        return user.public()


# --- Guard for everything else ---------------------------------------------------

PUBLIC = ("/auth/",)
OFFER = re.compile(r"/sessions/([0-9a-f-]{36})/api/offer")
MAX_OWNERS = 1000


class RequireLogin:
    """Allows only what Sparq uses: /auth/*, and for a logged-in user /start and the
    WebRTC offer of a voice session that same user started. Everything else the Pipecat
    runner offers (/api/offer, /client, /docs, websockets, ...) is refused.
    The bot gets the user (and their language) from the database, never from the client."""

    def __init__(self, app: ASGIApp):
        self.app = app
        self.owners: dict[str, int] = {}  # voice session id -> user id

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] == "lifespan" or (
            scope["type"] == "http" and (scope["path"].startswith(PUBLIC) or scope["method"] == "OPTIONS")
        ):
            return await self.app(scope, receive, send)
        if scope["type"] != "http":  # Sparq uses no websockets
            return await send({"type": "websocket.close", "code": 4403})

        user = await run_in_threadpool(user_from_token, HTTPConnection(scope).cookies.get(COOKIE))
        if user is None:
            return await JSONResponse({"detail": "Not logged in"}, 401)(scope, receive, send)

        path, method = scope["path"], scope["method"]
        offer = OFFER.fullmatch(path)
        if path == "/start" and method == "POST":
            send = self._remember_owner(send, user.id)
        elif not (offer and method in ("POST", "PATCH") and self.owners.get(offer[1]) == user.id):
            return await JSONResponse({"detail": "Not found"}, 404)(scope, receive, send)

        try:
            data = json.loads(await Request(scope, receive).body() or b"{}")
        except json.JSONDecodeError:
            data = None
        if not isinstance(data, dict):
            return await JSONResponse({"detail": "Invalid JSON"}, 400)(scope, receive, send)
        # The client's own bot data is dropped: it would replace the user from the database.
        # (The offer then gets the body that /start stored for this session.)
        for key in ("body", "request_data", "requestData"):
            data.pop(key, None)
        if path == "/start":
            data["body"] = {"user": user.public()}
        raw = json.dumps(data).encode()

        async def receive() -> dict:
            return {"type": "http.request", "body": raw, "more_body": False}

        await self.app(scope, receive, send)

    def _remember_owner(self, send: Send, user_id: int) -> Send:
        """Reads the session id from the /start response and stores who started it."""
        chunks: list[bytes] = []

        async def wrapped(message: dict):
            if message["type"] == "http.response.body":
                chunks.append(message.get("body", b""))
                if not message.get("more_body"):
                    try:
                        session_id = json.loads(b"".join(chunks)).get("sessionId")
                    except (ValueError, AttributeError):
                        session_id = None
                    if session_id:
                        if len(self.owners) >= MAX_OWNERS:
                            self.owners.pop(next(iter(self.owners)))  # forget the oldest
                        self.owners[session_id] = user_id
            await send(message)

        return wrapped
