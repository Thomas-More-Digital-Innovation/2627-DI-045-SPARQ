"""Ready-made app connectors: integrations built into Sparq, next to MCP servers.

Each integration is a module with an Integration: what an admin sets (admin_key), what
each user gives (their token or link), its tools, and how it shows: its texts per
language, category and icon. To add one: write a module like ics.py or trello.py and list
it in INTEGRATIONS. Nothing changes in the frontend: the catalogue, the admin form and
Settings show what the integration describes.
"""

import asyncio
import ipaddress
import socket
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from urllib.parse import urljoin, urlsplit

import httpx2 as httpx


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    properties: dict
    required: list[str]
    read_only: bool
    # (user's token, admin key or address (admin_url), arguments) -> what the LLM gets back
    run: Callable[[str, str | None, dict], Awaitable[object]]


@dataclass(frozen=True)
class Integration:
    label: str
    tools: list[Tool]
    can_write: bool
    admin_key: bool = False  # the admin sets one key for everyone (e.g. Trello's API key)
    # The admin sets the server's address (e.g. Home Assistant); it may be on the local network.
    admin_url: bool = False
    # Where a user gets their token: a URL template with {key} (admin key) or {url}, or None.
    token_url: str | None = None
    token_is_url: bool = False  # the user gives a link (ICS), checked as such
    # Where it shows in the catalogue: planning, dev, home, communication, data, other.
    category: str = "other"
    icon: str = "plug"  # a name the frontend knows (components/AppIcon.tsx); unknown: a plug
    # Per language ("en" required): name, description, and optionally how_to (for users,
    # next to the token field), placeholder, admin_key_hint, url_hint (for admins).
    texts: dict[str, dict[str, str]] = field(default_factory=dict)

    def text(self, language: str) -> dict[str, str]:
        """Its texts in this language, English where there is no translation."""
        return {"name": self.label, **self.texts.get("en", {}), **self.texts.get(language, {})}


# --- Fetching URLs that users give ---------------------------------------------------

MAX_BYTES = 5 * 1024 * 1024
TIMEOUT = 15


def public_host(host: str) -> bool:
    """Only internet addresses: never this server, the Docker network or other private ones."""
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global or ip.is_multicast:
            return False
    return True


def checked_url(url: str) -> str:
    """A link a user gave: webcal:// becomes https://; only public http(s) hosts.
    Raises ValueError otherwise."""
    url = url.strip()
    if url.lower().startswith("webcal://"):
        url = "https://" + url[len("webcal://"):]
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("Not an http(s) link")
    if not public_host(parts.hostname):
        raise ValueError("Only links to public internet addresses")
    return url


async def fetch_public(url: str) -> bytes:
    """GET a user's link: every redirect is checked too, and the size is limited."""
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False) as client:
        for _ in range(4):
            url = await asyncio.to_thread(checked_url, url)
            async with client.stream("GET", url) as response:
                # The name may resolve differently now than when checked (DNS rebinding):
                # read nothing from a server that is not on the internet.
                stream = response.extensions.get("network_stream")
                peer = stream.get_extra_info("server_addr") if stream else None
                if not (peer and ipaddress.ip_address(peer[0]).is_global):
                    raise ValueError("Only links to public internet addresses")
                if response.is_redirect and (location := response.headers.get("location")):
                    url = urljoin(url, location)
                    continue
                response.raise_for_status()
                data = b""
                async for chunk in response.aiter_bytes():
                    data += chunk
                    if len(data) > MAX_BYTES:
                        raise ValueError("The file is too large")
                return data
    raise ValueError("Too many redirects")


def _integrations() -> dict[str, Integration]:
    from app.integrations import github, home_assistant, ics, trello

    return {"ics": ics.INTEGRATION, "trello": trello.INTEGRATION, "home_assistant": home_assistant.INTEGRATION,
            "github": github.INTEGRATION}


INTEGRATIONS = _integrations()
