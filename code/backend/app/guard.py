"""The guard in front of every route: what may be reached, by whom.

Only what Sparq uses gets through: /auth/*, and for a logged-in user /admin/* (which checks
is_admin itself), /api/agents (which checks ownership itself), /api/connectors, /api/conversations (own only), /api/apps (own logins),
/api/expiring (own tokens; admins also connectors and apps), /start, and the WebRTC offer of
a voice session that same user started. Everything else the Pipecat runner offers
(/api/offer, /client, /docs, websockets, ...) is refused.

Two checks come first, for every route:
- No "." or ".." path segments. nginx matches its locations on the normalised path but
  forwards the path as sent: "/api/agents/../start" must not pass as an /api/agents route.
- Changes (POST, PUT, PATCH) must be JSON. Another site can only send that after a CORS
  check, so a page elsewhere (even another port on localhost, which counts as the same
  site for cookies) cannot make a logged-in browser change anything.
"""

import json
import re

from starlette.concurrency import run_in_threadpool
from starlette.requests import HTTPConnection, Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.agents import agent_for_session
from app.connectors import missing_kinds
from app.providers import KINDS
from app.auth import COOKIE, user_from_token

PUBLIC = ("/auth/",)
OFFER = re.compile(r"/sessions/([0-9a-f-]{36})/api/offer")
MAX_OWNERS = 1000


class RequireLogin:
    """See the module docstring. The bot gets the user, their language and the agent from
    the database, never from the client: the client only names which agent it wants."""

    def __init__(self, app: ASGIApp):
        self.app = app
        self.owners: dict[str, int] = {}  # voice session id -> user id

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] == "lifespan":
            return await self.app(scope, receive, send)
        if scope["type"] != "http":  # Sparq uses no websockets
            return await send({"type": "websocket.close", "code": 4403})

        path, method = scope["path"], scope["method"]
        if "/./" in f"{path}/" or "/../" in f"{path}/":
            return await JSONResponse({"detail": "Not found"}, 404)(scope, receive, send)
        content_type = HTTPConnection(scope).headers.get("content-type", "")
        if method in ("POST", "PUT", "PATCH") and not content_type.startswith("application/json"):
            return await JSONResponse({"detail": "Send JSON"}, 415)(scope, receive, send)
        if path.startswith(PUBLIC) or method == "OPTIONS":
            return await self.app(scope, receive, send)

        user = await run_in_threadpool(user_from_token, HTTPConnection(scope).cookies.get(COOKIE))
        if user is None:
            return await JSONResponse({"detail": "Not logged in"}, 401)(scope, receive, send)

        if path in ("/api/agents", "/api/connectors", "/api/conversations", "/api/apps", "/api/expiring") or path.startswith(
            ("/admin/", "/api/agents/", "/api/conversations/", "/api/apps/")
        ):
            return await self.app(scope, receive, send)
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
        client_body = data.pop("body", None)
        data.pop("request_data", None)
        data.pop("requestData", None)
        if path == "/start":
            # What the client chooses: a call or a chat, and which agent. Checked: shared or the user's own.
            chat = isinstance(client_body, dict) and client_body.get("mode") == "chat"
            agent_id = client_body.get("agent_id") if isinstance(client_body, dict) else None
            agent = await run_in_threadpool(agent_for_session, user, agent_id)
            if agent is None:
                return await JSONResponse({"detail": "Choose an agent"}, 422)(scope, receive, send)
            # Without an LLM (a call: also STT and TTS) the session would start and drop at once.
            if missing := await run_in_threadpool(missing_kinds, ("llm",) if chat else KINDS):
                return await JSONResponse({"detail": f"No {', '.join(missing)} connector"}, 409)(scope, receive, send)
            data["body"] = {"user": {**user.public(), "id": user.id}, "agent": agent,
                            "mode": "chat" if chat else "call",
                            # Goes on with this user's own last conversation (app.handover).
                            "continue": isinstance(client_body, dict) and client_body.get("continue") is True}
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
