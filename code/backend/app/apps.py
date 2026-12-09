"""App connectors: ready-made integrations (app.integrations: ICS calendar, Trello, ...) and
MCP servers (by URL) whose tools agents can use, and each user's own login.

Admins set up an app: its URL, how users log in, and what agents may do with it (only read,
or also write, with or without asking the user first). Users connect their own account in
Settings: with OAuth (the MCP standard: discovery, client registration, PKCE) or a token.
Tokens are stored encrypted (app.vault) and only ever sent to the app's own URL: changing
the URL (or how users log in) logs everyone out of that app.
The tools themselves are used in a voice session by app.app_tools.
"""

import base64
import hashlib
import json
import os
import re
import secrets
import threading
import time
from datetime import date
from typing import Annotated, Literal
from urllib.parse import urlencode, urlsplit

import httpx2 as httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import delete, select

from app.admin import require_admin
from app.auth import current_user
from app.db import Agent, App, AppLogin, Session, User
from app.integrations import INTEGRATIONS, checked_url, public_host
from app.vault import decrypt, encrypt

# Where users' browsers reach Sparq: the OAuth login returns there.
PUBLIC_URL = os.getenv("PUBLIC_URL", "http://localhost:3000").rstrip("/")
REDIRECT_URI = f"{PUBLIC_URL}/api/apps/callback"
TIMEOUT = 15  # seconds, for every OAuth request


# --- Logins -------------------------------------------------------------------------


def _store_login(db, user_id: int, app_id: int, data: dict, expires_on: date | None = None):
    """expires_on: a token the user entered, when they know it stops working (app.expiry).
    OAuth logins renew themselves: they have none."""
    db.merge(AppLogin(user_id=user_id, app_id=app_id, secret=encrypt(json.dumps(data)), expires_on=expires_on))


def _token_data(response: httpx.Response, old: dict | None = None) -> dict:
    """From an OAuth token response; keeps what the server did not send again."""
    if response.status_code != 200:
        raise ValueError(f"token request failed ({response.status_code})")
    body = response.json()
    if not isinstance(body.get("access_token"), str):
        raise ValueError("no access token")
    data = dict(old or {})
    data["access_token"] = body["access_token"]
    if body.get("refresh_token"):
        data["refresh_token"] = body["refresh_token"]
    expires_in = body.get("expires_in")
    data["expires_at"] = time.time() + float(expires_in) if isinstance(expires_in, (int, float)) else None
    return data


def _client_secret(app: App) -> str | None:
    return decrypt(app.client_secret, f"The OAuth client secret of {app.name}") if app.client_secret else None


def admin_key(app: App) -> str | None:
    return decrypt(app.admin_key, f"The key of {app.name}") if app.admin_key else None


def access_token(user_id: int | None, app: App) -> str | None:
    """The token for this app: the shared one, or the user's own (refreshed when it has expired);
    None: not (or no longer) connected. Makes network requests: call it from a thread."""
    if app.auth == "shared":
        return decrypt(app.shared_token, f"The shared login of {app.name}") if app.shared_token else None
    if app.auth == "none" or user_id is None:
        return None
    with Session() as db:
        login = db.get(AppLogin, (user_id, app.id))
        if login is None:
            return None
        data = json.loads(decrypt(login.secret, f"Your login at {app.name}"))
        expires_at = data.get("expires_at")
        if app.auth == "oauth" and expires_at and expires_at < time.time() + 60:
            if not data.get("refresh_token"):
                return None
            form = {"grant_type": "refresh_token", "refresh_token": data["refresh_token"],
                    "client_id": app.client_id, "resource": data.get("resource")}
            if secret := _client_secret(app):
                form["client_secret"] = secret
            try:
                with httpx.Client(timeout=TIMEOUT) as client:
                    data = _token_data(client.post(data["token_endpoint"], data=_given(form),
                                                   headers={"Accept": "application/json"}), data)
            except (httpx.HTTPError, ValueError):
                return None  # the user connects again in Settings
            _store_login(db, user_id, app.id, data)
            db.commit()
        return data["access_token"]


def _given(values: dict) -> dict:
    return {k: v for k, v in values.items() if v is not None}


# --- OAuth discovery (MCP authorization spec) -----------------------------------------


def _well_known(base: str, name: str) -> list[str]:
    parts = urlsplit(base)
    origin, path = f"{parts.scheme}://{parts.netloc}", parts.path.rstrip("/")
    return [f"{origin}/.well-known/{name}{path}", f"{origin}/.well-known/{name}"] if path else [f"{origin}/.well-known/{name}"]


def _first_json(client: httpx.Client, urls: list[str]) -> dict:
    for url in urls:
        try:
            response = client.get(url, headers={"Accept": "application/json"})
            if response.status_code == 200 and isinstance(body := response.json(), dict):
                return body
        except (httpx.HTTPError, ValueError):
            continue
    return {}


def _discover(client: httpx.Client, url: str) -> dict:
    """Where users log in for this MCP server, and with which endpoints. What the server
    advertises is only followed to its own host or the public internet: never to this
    server's own network."""
    own_host = urlsplit(url).hostname

    def _http_url(value) -> str | None:
        host = urlsplit(value).hostname if isinstance(value, str) and value.startswith(("https://", "http://")) else None
        return value if host and (host == own_host or public_host(host)) else None

    hinted = []
    try:  # an MCP server that needs a login answers 401, and may say where its metadata is
        response = client.post(url, json={"jsonrpc": "2.0", "id": 1, "method": "ping"},
                               headers={"Accept": "application/json, text/event-stream"})
        if match := re.search(r'resource_metadata="([^"]+)"', response.headers.get("www-authenticate", "")):
            hinted = [u for u in [_http_url(match[1])] if u]
    except httpx.HTTPError:
        pass
    resource = _first_json(client, hinted + _well_known(url, "oauth-protected-resource"))
    servers = resource.get("authorization_servers") or []
    issuer = _http_url(servers[0] if servers else None) or url
    meta = _first_json(client, _well_known(issuer, "oauth-authorization-server") + _well_known(issuer, "openid-configuration"))
    endpoints = {name: _http_url(meta.get(name)) for name in ("authorization_endpoint", "token_endpoint", "registration_endpoint")}
    if not (endpoints["authorization_endpoint"] and endpoints["token_endpoint"]):
        raise HTTPException(502, "This app offers no OAuth login Sparq can use")
    scopes = resource.get("scopes_supported")
    return {**endpoints, "resource": _http_url(resource.get("resource")) or url,
            "scope": " ".join(scopes) if isinstance(scopes, list) and all(isinstance(s, str) for s in scopes) else None}


def _register_client(db, client: httpx.Client, app: App, registration_endpoint: str | None):
    """Sparq's OAuth client at this app: registered once (dynamic client registration)."""
    if app.client_id:
        return
    if not registration_endpoint:
        raise HTTPException(502, "This app needs an OAuth client ID: an admin sets it in Manage")
    try:
        response = client.post(registration_endpoint, json={
            "client_name": "Sparq", "redirect_uris": [REDIRECT_URI], "token_endpoint_auth_method": "none",
            "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"],
        })
        body = response.json()
        app.client_id = str(body["client_id"])
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(502, "Sparq could not register at this app") from None
    app.client_secret = encrypt(body["client_secret"]) if isinstance(body.get("client_secret"), str) else None
    db.commit()


# Logins in progress: state -> who, which app, the PKCE verifier and where to get the token.
pending: dict[str, dict] = {}
pending_lock = threading.Lock()
PENDING_MINUTES, MAX_PENDING = 10, 1000


def _remember(state: str, value: dict):
    with pending_lock:
        for key in [k for k, v in pending.items() if v["expires"] < time.time()]:
            del pending[key]
        if len(pending) >= MAX_PENDING:
            pending.pop(next(iter(pending)))
        pending[state] = {**value, "expires": time.time() + PENDING_MINUTES * 60}


# --- Routes for users --------------------------------------------------------------------

router = APIRouter()


def _app(db, app_id: int) -> App:
    app = db.get(App, app_id)
    if app is None:
        raise HTTPException(404, "App not found")
    return app


def _look(app_kind: str, language: str) -> dict:
    """How a kind of app shows: its name, category, icon and help texts (MCP: the frontend's)."""
    integration = INTEGRATIONS.get(app_kind)
    if integration is None:
        return {"kind_name": None, "category": "custom", "icon": "plug", "token_is_url": False}
    text = integration.text(language)
    return {"kind_name": text["name"], "category": integration.category, "icon": integration.icon,
            "token_is_url": integration.token_is_url, "how_to": text.get("how_to"),
            "placeholder": text.get("placeholder")}


@router.get("/api/apps")
def my_apps(user: User = Depends(current_user)):
    """Every app (for the agent form), whether this user is connected, and whether an agent
    they can talk to uses it (Settings only asks them to connect those)."""
    from app.agents import visible

    with Session() as db:
        mine = dict(db.execute(select(AppLogin.app_id, AppLogin.expires_on).where(AppLogin.user_id == user.id)).all())
        used = {i for ids in db.scalars(select(Agent.apps).where(visible(user))) for i in ids or []}
        return [
            {"id": a.id, "kind": a.kind, "name": a.name, "auth": a.auth, "access": a.access, "confirm": a.confirm,
             "connected": a.auth in ("none", "shared") or a.id in mine, "used": a.id in used,
             "expires_on": mine.get(a.id) if a.auth == "token" else None,
             "token_url": _token_url(a), **_look(a.kind, user.language)}
            for a in db.scalars(select(App).order_by(App.name))
        ]


def _token_url(app: App) -> str | None:
    """Where a user creates their token, for integrations that have such a page."""
    integration = INTEGRATIONS.get(app.kind)
    if not (integration and integration.token_url):
        return None
    try:
        key = admin_key(app)
    except ValueError:
        return None
    if ("{key}" in integration.token_url and not key) or ("{url}" in integration.token_url and not app.url):
        return None
    return integration.token_url.format(key=key, url=(app.url or "").rstrip("/"))


@router.post("/api/apps/{app_id}/connect")
def connect(app_id: int, user: User = Depends(current_user)):
    """Starts the OAuth login: returns where the browser goes to log in."""
    with Session() as db, httpx.Client(timeout=TIMEOUT, follow_redirects=True) as client:
        app = _app(db, app_id)
        if app.auth != "oauth":
            raise HTTPException(409, "This app does not use an OAuth login")
        meta = _discover(client, app.url)
        _register_client(db, client, app, meta["registration_endpoint"])
        state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        _remember(state, {"user_id": user.id, "app_id": app.id, "app_url": app.url, "verifier": verifier,
                          "token_endpoint": meta["token_endpoint"], "resource": meta["resource"]})
        query = _given({
            "response_type": "code", "client_id": app.client_id, "redirect_uri": REDIRECT_URI, "state": state,
            "code_challenge": challenge, "code_challenge_method": "S256",
            "resource": meta["resource"], "scope": meta["scope"],
        })
        separator = "&" if "?" in meta["authorization_endpoint"] else "?"
        return {"url": f"{meta['authorization_endpoint']}{separator}{urlencode(query)}"}


@router.get("/api/apps/callback")
def callback(state: str = "", code: str = "", user: User = Depends(current_user)):
    """The app sends the browser back here after the login (the session cookie comes along:
    SameSite=Lax allows that for a top-level navigation)."""
    # Only the user who started this login (someone else's attempt does not use it up),
    # within the time, and with a code.
    with pending_lock:
        login = pending.pop(state, None) if pending.get(state, {}).get("user_id") == user.id else None
    if not (login and login["expires"] > time.time() and code):
        return RedirectResponse("/settings?app=failed", 303)
    with Session() as db:
        app = db.get(App, login["app_id"])
        # Changed meanwhile: the token would belong to the old server.
        if app is None or app.auth != "oauth" or app.url != login["app_url"]:
            return RedirectResponse("/settings?app=failed", 303)
        form = {"grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT_URI,
                "client_id": app.client_id, "code_verifier": login["verifier"], "resource": login["resource"]}
        try:
            if secret := _client_secret(app):
                form["client_secret"] = secret
            with httpx.Client(timeout=TIMEOUT) as client:
                data = _token_data(client.post(login["token_endpoint"], data=_given(form),
                                               headers={"Accept": "application/json"}))
        except (httpx.HTTPError, ValueError):
            return RedirectResponse("/settings?app=failed", 303)
        _store_login(db, user.id, app.id, {**data, "token_endpoint": login["token_endpoint"],
                                           "resource": login["resource"]})
        db.commit()
    return RedirectResponse("/settings?app=connected", 303)


class Token(BaseModel):
    token: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4096)]
    expires_on: date | None = None  # when the token stops working, if the user knows


@router.put("/api/apps/{app_id}/token", status_code=204)
def set_token(app_id: int, body: Token, user: User = Depends(current_user)):
    """For apps where users log in with their own token (e.g. a personal access token)."""
    with Session() as db:
        app = _app(db, app_id)
        if app.auth != "token":
            raise HTTPException(409, "This app does not use a token")
        token = body.token
        if app.kind in INTEGRATIONS and INTEGRATIONS[app.kind].token_is_url:
            try:  # fetched by the server later: only public internet links (no internal services)
                token = checked_url(token)
            except ValueError as e:
                raise HTTPException(422, str(e)) from None
        _store_login(db, user.id, app_id, {"access_token": token}, body.expires_on)
        db.commit()


@router.delete("/api/apps/{app_id}/login", status_code=204)
def disconnect(app_id: int, user: User = Depends(current_user)):
    with Session() as db:
        db.execute(delete(AppLogin).where(AppLogin.user_id == user.id, AppLogin.app_id == app_id))
        db.commit()


# --- Routes for admins ---------------------------------------------------------------------

admin = APIRouter(prefix="/admin/apps", dependencies=[Depends(require_admin)])
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Url = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500, pattern=r"^https?://\S+$")]


class AppChanges(BaseModel):
    name: Name | None = None
    admin_key: str | None = Field(None, max_length=4096)  # integrations that need one; empty: keep
    url: Url | None = None
    auth: Literal["none", "oauth", "token", "shared"] | None = None  # shared: shared_token, for everyone
    shared_token: str | None = Field(None, max_length=4096)  # empty: keep
    access: Literal["read", "write"] | None = None
    confirm: bool | None = None  # write: ask the user before changing anything
    client_id: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None  # "" clears
    client_secret: str | None = Field(None, max_length=4096)  # empty: keep
    # When the admin's key, shared token or client secret stops working; null clears, left out: keep.
    key_expires_on: date | None = None


class NewApp(AppChanges):
    kind: Annotated[str, StringConstraints(max_length=40)] = "mcp"  # mcp, or a key of app.integrations.INTEGRATIONS
    name: Name


def _admin_row(a: App) -> dict:
    return {"id": a.id, "kind": a.kind, "name": a.name, "url": a.url, "auth": a.auth, "access": a.access,
            "confirm": a.confirm, "client_id": a.client_id, "has_client_secret": a.client_secret is not None,
            "has_admin_key": a.admin_key is not None, "has_shared_token": a.shared_token is not None,
            "key_expires_on": a.key_expires_on}


def _apply(db, app: App, changes: AppChanges):
    if app.id is not None and (
        (changes.url is not None and changes.url != app.url) or (changes.auth is not None and changes.auth != app.auth)
    ):
        # Tokens belong to the old server: never send them to a new URL. Log everyone out.
        db.execute(delete(AppLogin).where(AppLogin.app_id == app.id))
        if changes.client_id is None:
            app.client_id = None  # registered at the old server
        if changes.url is not None and changes.url != app.url:
            # Secrets go to this URL: a new URL needs them again, so nobody can send a
            # secret they never saw to a server of their own.
            app.client_secret = app.shared_token = None
    for field in ("name", "url", "auth", "access", "confirm"):
        if (value := getattr(changes, field)) is not None:
            setattr(app, field, value)
    if changes.client_id is not None:
        app.client_id = changes.client_id or None
        app.client_secret = None if not changes.client_id else app.client_secret
    if changes.client_secret and changes.client_secret.strip():
        app.client_secret = encrypt(changes.client_secret.strip())
    if "key_expires_on" in changes.model_fields_set:
        app.key_expires_on = changes.key_expires_on
    if changes.admin_key and changes.admin_key.strip():
        if app.id is not None:  # users' tokens were made with the old key
            db.execute(delete(AppLogin).where(AppLogin.app_id == app.id))
        app.admin_key = encrypt(changes.admin_key.strip())

    integration = INTEGRATIONS.get(app.kind)
    if changes.shared_token and changes.shared_token.strip():
        token = changes.shared_token.strip()
        if integration and integration.token_is_url:
            try:  # fetched by the server: only public internet links
                token = checked_url(token)
            except ValueError as e:
                raise HTTPException(422, str(e)) from None
        app.shared_token = encrypt(token)
    if integration:  # ready-made: each user's token or link, or a shared one
        app.client_id = app.client_secret = None
        if not integration.admin_url:
            app.url = None
        elif not app.url:
            raise HTTPException(422, f"{integration.label} needs its address")
        if app.auth not in ("token", "shared"):
            app.auth = "token"
        if not integration.can_write:
            app.access = "read"
        if integration.admin_key and app.admin_key is None:
            raise HTTPException(422, f"{integration.label} needs its API key")
    elif not (app.url and app.auth):
        raise HTTPException(422, "An MCP app needs a URL and a login type")
    if app.auth != "shared":
        app.shared_token = None
    elif app.shared_token is None:
        raise HTTPException(422, "A shared login needs its token")
    if not (app.admin_key or app.shared_token or app.client_secret):
        app.key_expires_on = None  # no secret of the admin's, nothing to expire


@admin.get("/kinds")
def kinds(user: User = Depends(require_admin)):
    """The ready-made integrations, for the catalogue and the admin form, in the admin's language."""
    result = []
    for kind, i in INTEGRATIONS.items():
        text = i.text(user.language)
        result.append({
            "id": kind, "name": text["name"], "description": text.get("description", ""),
            "category": i.category, "icon": i.icon, "can_write": i.can_write, "admin_key": i.admin_key,
            "admin_url": i.admin_url, "token_is_url": i.token_is_url,
            "admin_key_hint": text.get("admin_key_hint"), "url_hint": text.get("url_hint"),
            "tools": [{"name": t.name, "read_only": t.read_only} for t in i.tools],
        })
    return result


@admin.get("")
def list_apps():
    with Session() as db:
        return [_admin_row(a) for a in db.scalars(select(App).order_by(App.name))]


@admin.post("", status_code=201)
def create_app(body: NewApp):
    if body.kind != "mcp" and body.kind not in INTEGRATIONS:
        raise HTTPException(422, "Unknown kind of app")
    with Session() as db:
        app = App(kind=body.kind, name=body.name, url=body.url, auth=body.auth, access="read", confirm=True)
        _apply(db, app, body)
        db.add(app)
        db.commit()
        return _admin_row(app)


@admin.patch("/{app_id}")
def change_app(app_id: int, changes: AppChanges):
    with Session() as db:
        app = _app(db, app_id)
        _apply(db, app, changes)
        db.commit()
        return _admin_row(app)


@admin.delete("/{app_id}", status_code=204)
def delete_app(app_id: int):
    """Its logins go too; agents that used it simply no longer have it."""
    with Session() as db:
        db.delete(_app(db, app_id))
        db.commit()


router.include_router(admin)
