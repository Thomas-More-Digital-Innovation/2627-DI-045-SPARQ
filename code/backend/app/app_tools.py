"""The tools of an agent's app connectors (ready-made integrations and MCP servers), for one
voice session.

Each app gets its own connection, with the user's own login. What the LLM may use follows
the app's settings (app.apps):
  read                only the tools the server marks as read-only (readOnlyHint)
  write               all tools
  write + confirm     a tool that may change something runs only when the agent proposed
                      exactly that call in its previous turn and the user has answered once
                      since: the first call returns "ask first". Older proposals don't count.
Apps that are not connected, or not reachable, are left out (the agent is told why).
A key or token whose expiry date (app.expiry) has passed is still tried (the date may be
wrong), but the agent is told, so it can say who replaces it and where if the app fails.
"""

import asyncio
import json
import re
from datetime import date

import httpx2 as httpx
from loguru import logger
from mcp.client.session import ClientSession
from mcp.client.streamable_http import streamable_http_client
from mcp.types import PaginatedRequestParams
from pipecat.adapters.llm.schemas.function_schema import FunctionSchema
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.services.llm_service import FunctionCallParams
from sqlalchemy import select

from app.apps import access_token, admin_key
from app.db import App, AppLogin, Session
from app.integrations import INTEGRATIONS, Tool
from app.turns import is_waiting

CONNECT_TIMEOUT = 20  # seconds per app, at the start of a session
MAX_RESULT = 20_000  # characters of a tool result given to the LLM


class _Connection:
    """One MCP session, held open by its own task: an MCP session must be opened and closed
    in one task, and a failing connection must not take the voice session down with it."""

    def __init__(self, app: App, token: str | None):
        self.app, self.token = app, token
        self.session: ClientSession | None = None
        self._closing = asyncio.Event()
        self._task: asyncio.Task | None = None

    async def open(self) -> list:
        ready = asyncio.get_running_loop().create_future()
        self._task = asyncio.create_task(self._run(ready))
        try:
            return await asyncio.wait_for(ready, CONNECT_TIMEOUT)
        except BaseException:
            self._task.cancel()
            raise

    async def _run(self, ready: asyncio.Future):
        headers = {"Authorization": f"Bearer {self.token}"} if self.token else {}
        try:
            # No redirects: the token goes to the app's own URL only.
            async with (
                httpx.AsyncClient(headers=headers, timeout=httpx.Timeout(30, read=300)) as client,
                streamable_http_client(self.app.url, http_client=client) as (read, write),
                ClientSession(read, write) as session,
            ):
                await session.initialize()
                tools, cursor = [], None
                while True:
                    page = await session.list_tools(params=PaginatedRequestParams(cursor=cursor) if cursor else None)
                    tools += page.tools
                    if not (cursor := getattr(page, "next_cursor", None)):
                        break
                self.session = session
                ready.set_result(tools)
                await self._closing.wait()
        except asyncio.CancelledError:
            raise
        except BaseException as e:
            if not ready.done():
                ready.set_exception(RuntimeError(_cause(e)))
            else:
                logger.warning(f"App {self.app.name} disconnected: {_cause(e)}")
        finally:
            self.session = None

    async def close(self):
        self._closing.set()
        if self._task:
            try:
                await asyncio.wait_for(self._task, 5)
            except BaseException:
                self._task.cancel()


def _load(user_id: int | None, app_ids: list) -> list[tuple[App, str | None, str | None, bool, str | None]]:
    """Per app: the app, the user's token, the admin key (or address), whether the user is
    connected, and what has expired (by its date), for the agent: None if nothing."""
    ids = [i for i in app_ids if isinstance(i, int)]
    with Session() as db:
        apps = list(db.scalars(select(App).where(App.id.in_(ids)).order_by(App.name))) if ids else []
        own = dict(db.execute(select(AppLogin.app_id, AppLogin.expires_on)
                              .where(AppLogin.user_id == user_id, AppLogin.app_id.in_(ids))).all()) if ids and user_id else {}
    result = []
    for app in apps:
        try:
            integration = INTEGRATIONS.get(app.kind)
            key = app.url if integration and integration.admin_url else admin_key(app)
            token = access_token(user_id, app)
        except ValueError:  # stored with another CONNECTOR_SECRET
            key = token = None
        result.append((app, token, key, app.auth == "none" or token is not None, _expired(app, own.get(app.id))))
    return result


def _expired(app: App, own: date | None) -> str | None:
    """What has passed its expiry date, and who replaces it where (said by the agent)."""
    today = date.today()
    if app.auth == "token" and own and own < today:
        return (f"the user's own token for {app.name} expired on {own:%Y-%m-%d}: "
                "they enter a new one in Settings, under Apps (Replace)")
    if app.key_expires_on and app.key_expires_on < today:
        return (f"the key of {app.name} expired on {app.key_expires_on:%Y-%m-%d}: "
                "an admin replaces it in Manage, under App connectors (the user can't)")
    return None


def _cause(error: BaseException) -> str:
    """The first real error inside exception groups (anyio wraps them), for the log."""
    while isinstance(error, BaseExceptionGroup) and error.exceptions:
        error = error.exceptions[0]
    return f"{type(error).__name__}: {str(error)[:200]}"


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_") or "app"


def _text(result) -> str:
    parts = [getattr(c, "text", "") for c in getattr(result, "content", None) or []]
    return "\n".join(p for p in parts if p)[:MAX_RESULT]


def _mcp_tools(connection: _Connection, tools: list) -> list[Tool]:
    """MCP tools in the same shape as the built-in ones."""

    def runner(tool_name: str):
        async def run(_token, _key, arguments: dict):
            if connection.session is None:
                raise ValueError(f"{connection.app.name} can't be reached right now")
            result = await connection.session.call_tool(tool_name, arguments, read_timeout_seconds=60)
            if getattr(result, "is_error", False):
                raise ValueError(_text(result) or "The app reported an error")
            return _text(result)

        return run

    converted = []
    for tool in tools:
        annotations = getattr(tool, "annotations", None)
        schema = getattr(tool, "input_schema", None) or {}
        converted.append(Tool(
            name=tool.name,
            description=tool.description or tool.title or tool.name,
            properties=schema.get("properties") or {},
            required=schema.get("required") or [],
            read_only=bool(annotations and getattr(annotations, "read_only_hint", False)),
            run=runner(tool.name),
        ))
    return converted


class AppTools:
    """The agent's apps for one session: open() before the pipeline, close() after."""

    def __init__(self, user_id: int | None, app_ids: list):
        self.user_id, self.app_ids = user_id, app_ids
        self.schemas: list[FunctionSchema] = []
        self.handlers: dict = {}
        self.notes: list[str] = []
        self.context: LLMContext | None = None  # set by the bot: confirmations count user turns
        self._expired: dict[int, str] = {}  # app id -> what expired, for notes and errors
        self._connections: list[_Connection] = []

    async def open(self):
        if not self.app_ids:
            return
        loaded = await asyncio.to_thread(_load, self.user_id, self.app_ids)
        connections = []
        self._expired = {app.id: expired for app, *_, expired in loaded if expired}
        for app, token, key, connected, expired in loaded:
            if not connected:
                self.notes.append(f"{app.name} is not connected for this user: if they ask for it, "
                                  "tell them to connect it in Settings, under Apps.")
            elif app.kind in INTEGRATIONS:
                self._add(app, INTEGRATIONS[app.kind].tools, token, key)
            else:
                connections.append(_Connection(app, token))
        results = await asyncio.gather(*(c.open() for c in connections), return_exceptions=True)
        for connection, tools in zip(connections, results):
            if isinstance(tools, BaseException):
                logger.warning(f"App {connection.app.name} not reachable: {tools}")
                if expired := self._expired.get(connection.app.id):
                    again = f" Most likely because {expired}."
                elif connection.app.auth in ("oauth", "token"):
                    again = " Their login may have expired: if it keeps failing, they can connect it again in Settings."
                else:
                    again = ""
                self.notes.append(f"{connection.app.name} can't be reached right now.{again} If they ask for it, say so.")
                await connection.close()
                continue
            self._connections.append(connection)
            self._add(connection.app, _mcp_tools(connection, tools), connection.token, None)

    def _warn_expired(self, app: App):
        """Tried anyway (the date may be wrong): if the app fails, the agent says why and who acts."""
        if expired := self._expired.get(app.id):
            self.notes.append(f"Note: {expired}. If {app.name} fails, tell the user exactly that, "
                              "in one short sentence, instead of a vague error.")

    def _add(self, app: App, tools: list[Tool], token: str | None, key: str | None):
        prefix = _slug(app.name)
        for tool in tools:
            if app.access == "read" and not tool.read_only:
                continue  # unmarked tools count as writing: the safe side
            name = base = re.sub(r"[^a-zA-Z0-9_-]", "_", f"{prefix}_{tool.name}")[:60]
            n = 1
            while name in self.handlers:
                name, n = f"{base}_{n}", n + 1
            self.schemas.append(FunctionSchema(
                name=name,
                description=f"[{app.name}] {tool.description}"[:1000],
                properties=tool.properties,
                required=tool.required,
            ))
            self.handlers[name] = self._handler(app, tool, token, key, ask=not tool.read_only and app.confirm)
        rights = "it can only read" if app.access == "read" else (
            "before anything that changes something, say exactly what you will do and wait for a clear yes"
            if app.confirm else "it can also change things")
        self.notes.append(f"You can use {app.name} (tools starting with {prefix}_): {rights}.")
        self._warn_expired(app)

    def _user_turns(self) -> int:
        # A sentence the agent waited for ("wait...", "yes, do it") arrives in parts: one answer.
        messages = self.context.get_messages() if self.context else []
        return sum(1 for before, m in zip([None, *messages], messages)
                   if isinstance(m, dict) and m.get("role") == "user" and not is_waiting(before))

    def _handler(self, app: App, tool: Tool, token: str | None, key: str | None, ask: bool):
        proposed: dict[str, int] = {}  # arguments -> user turns when the agent last proposed them

        async def handler(params: FunctionCallParams):
            arguments = dict(params.arguments or {})
            if ask:
                # Runs only when the same call was proposed just before the user's last words:
                # one answer later. A proposal the user answered earlier (maybe with "no") is
                # stale, so the agent has to ask again.
                key_ = json.dumps(arguments, sort_keys=True, default=str)
                turns = self._user_turns()
                if proposed.get(key_) != turns - 1:
                    proposed[key_] = turns
                    await params.result_callback({
                        "done": False,
                        "instruction": "Not done yet. Tell the user exactly what you are about to do and ask "
                                       "them to confirm. Only if they clearly agree, call this tool again with "
                                       "exactly the same arguments.",
                    })
                    return
                del proposed[key_]
            try:
                result = await tool.run(token, key, arguments)
            except Exception as e:  # the agent hears what went wrong, the session goes on
                message = str(e) if isinstance(e, ValueError) else type(e).__name__
                if expired := self._expired.get(app.id):
                    message += f" (probably because {expired})"
                await params.result_callback({"error": f"{app.name}: {message}"[:700]})
                return
            text = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, default=str)
            await params.result_callback({"result": text[:MAX_RESULT]})

        return handler

    def register(self, llm):
        for name, handler in self.handlers.items():
            llm.register_function(name, handler)

    async def close(self):
        await asyncio.gather(*(c.close() for c in self._connections), return_exceptions=True)
