"""Login with email and password.

The session token lives in an HttpOnly cookie; the database only stores its hash.
app.guard protects every other route.
"""

import hashlib
import ipaddress
import os
import secrets
import threading
from datetime import UTC, datetime, timedelta
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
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


def set_password(user_id: int, password: str, keep_session: str | None = None):
    """A new password; every login session of this user ends, except keep_session (the cookie
    of whoever changed their own password). Raises ValueError when it is too short."""
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"Password must be at least {MIN_PASSWORD} characters")
    with Session() as db:
        user = db.get(User, user_id)
        if user is None:
            raise HTTPException(404, "User not found")
        user.password_hash = hash_password(password)
        ended = delete(LoginSession).where(LoginSession.user_id == user_id)
        if keep_session:
            ended = ended.where(LoginSession.token_hash != _token_hash(keep_session))
        db.execute(ended)
        db.commit()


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


# Failed logins, in memory (per process): slows down password guessing, without letting anyone
# lock someone else out. Counted per email *and* address: wrong passwords from elsewhere don't
# block the real user. Per address over all emails too: one address can't try many accounts.
MAX_FAILURES = 5  # per email from one address
MAX_ADDRESS_FAILURES = 30  # per address, all emails together
LOCKOUT, MAX_TRACKED = timedelta(minutes=15), 10_000
failures: dict[tuple, list[datetime]] = {}  # ("email", email, address) or ("address", address)
failures_lock = threading.Lock()  # login runs in a thread pool


def client_address(request: Request) -> str:
    """The browser's address. Behind nginx (Docker) the direct peer is nginx: it passes the real
    address in X-Real-IP. Only believed from a private address (nginx, or this machine), so
    nobody on the internet can choose their own address to dodge the limit."""
    peer = request.client.host if request.client else ""
    forwarded = request.headers.get("x-real-ip", "").strip()
    try:
        if forwarded and ipaddress.ip_address(peer).is_private:
            return str(ipaddress.ip_address(forwarded))
    except ValueError:
        pass
    return peer


def _recent(key: tuple) -> list[datetime]:
    return [t for t in failures.get(key, []) if t > now() - LOCKOUT]


def _blocked(email: str, address: str) -> bool:
    with failures_lock:
        return (len(_recent(("email", email, address))) >= MAX_FAILURES
                or len(_recent(("address", address))) >= MAX_ADDRESS_FAILURES)


def _record_failure(email: str, address: str):
    with failures_lock:
        if len(failures) >= MAX_TRACKED:
            # Bound memory, but keep what is blocked: spraying made-up emails must not lift a block.
            for key in [k for k in failures if len(_recent(k)) < MAX_FAILURES]:
                del failures[key]
        for key in (("email", email, address), ("address", address)):
            failures[key] = _recent(key) + [now()]


def _clear_failures(email: str, address: str):
    """After a correct password: this email from this address starts afresh (the address count
    stays, so a guesser who owns one account can't reset their limit by logging in to it)."""
    with failures_lock:
        failures.pop(("email", email, address), None)


@router.post("/login")
def login(body: LoginRequest, request: Request, response: Response):
    email, address = body.email.strip().lower(), client_address(request)
    if _blocked(email, address):
        raise HTTPException(429, "Too many attempts, try again in 15 minutes")

    with Session() as db:
        user = db.scalar(select(User).where(User.email == email))
        try:
            hasher.verify(user.password_hash if user else DUMMY_HASH, body.password)
        except VerificationError:
            user = None
        if user is None:
            _record_failure(email, address)
            raise HTTPException(401, "Wrong email or password")
        _clear_failures(email, address)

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


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=1024)
    new_password: str = Field(max_length=1024)  # bounds the hashing work per request


@router.post("/password", status_code=204)
def change_password(body: PasswordChange, request: Request, user: User = Depends(current_user),
                    sparq_session: str | None = Cookie(None)):
    """Your own password, with the current one (a session left open on another computer must not
    be enough). Your other sessions end; this one stays. Wrong guesses count like logins."""
    address = client_address(request)
    if _blocked(user.email, address):
        raise HTTPException(429, "Too many attempts, try again in 15 minutes")
    try:
        hasher.verify(user.password_hash, body.current_password)
    except VerificationError:
        _record_failure(user.email, address)
        raise HTTPException(403, "The current password is wrong") from None
    try:
        set_password(user.id, body.new_password, keep_session=sparq_session)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
