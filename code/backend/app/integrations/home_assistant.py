"""Home Assistant: the admin sets the address of the Home Assistant server (it may be on the
local network); each user gives a long-lived access token (or the admin sets a shared one).
Reads the state of devices; writes by calling services (turn a light on, ...)."""

import re

import httpx2 as httpx

from app.integrations import Integration, Tool

NAME = re.compile(r"^[a-z0-9_]+$")  # domains and services: nothing else ends up in a path
ENTITY = re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$")
MAX_ENTITIES = 100
TARGETS = {"entity_id", "device_id", "area_id", "floor_id", "label_id", "target"}
# What agents may control. Not: locks and alarms (security of the house), scripts, automations
# and shell commands (could do anything), or Home Assistant itself (restart, ...).
DOMAINS = {"light", "switch", "fan", "climate", "cover", "media_player", "scene", "vacuum", "humidifier",
           "water_heater", "input_boolean", "input_number", "input_select", "number", "select", "button"}


def _check(pattern: re.Pattern, args: dict, name: str) -> str:
    value = str(args.get(name) or "").strip().lower()
    if not pattern.fullmatch(value):
        raise ValueError(f"{name} is not valid: use what list_entities returns (like light.kitchen)")
    return value


async def _call(method: str, path: str, token: str, url: str | None, body: dict | None = None):
    if not url:
        raise ValueError("An admin has not set the Home Assistant address yet")
    # No redirects: the token goes to the admin's address only.
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.request(method, f"{url.rstrip('/')}/api{path}", json=body,
                                        headers={"Authorization": f"Bearer {token}"})
    if response.status_code in (401, 403):
        raise ValueError("Home Assistant refused the login (the token may have expired or been removed)")
    if response.status_code == 404:
        raise ValueError("Home Assistant does not know that device or service")
    response.raise_for_status()
    return response.json()


def _short(state: dict) -> dict:
    return {"entity_id": state["entity_id"], "name": state.get("attributes", {}).get("friendly_name"),
            "state": state.get("state")}


async def list_entities(token, url, args):
    domain = str(args.get("domain") or "").strip().lower()
    query = str(args.get("query") or "").strip().lower()
    found = [_short(s) for s in await _call("GET", "/states", token, url)
             if (not domain or s["entity_id"].startswith(domain + "."))
             and (not query or query in f"{s['entity_id']} {s.get('attributes', {}).get('friendly_name', '')}".lower())]
    return found[:MAX_ENTITIES] + ([{"note": f"{len(found) - MAX_ENTITIES} more: narrow it down"}]
                                   if len(found) > MAX_ENTITIES else [])


async def get_state(token, url, args):
    state = await _call("GET", f"/states/{_check(ENTITY, args, 'entity_id')}", token, url)
    return {**_short(state), "attributes": state.get("attributes"), "last_changed": state.get("last_changed")}


async def call_service(token, url, args):
    domain, service = _check(NAME, args, "domain"), _check(NAME, args, "service")
    entity_id = _check(ENTITY, args, "entity_id")
    if domain not in DOMAINS:
        raise ValueError(f"Sparq may not control {domain} devices (allowed: {', '.join(sorted(DOMAINS))})")
    if not entity_id.startswith(domain + "."):
        raise ValueError(f"Use a {domain} service for {entity_id}")
    data = args.get("data") if isinstance(args.get("data"), dict) else {}
    # Only this one device: Home Assistant also takes other targets (an area, a device, a label,
    # a floor) in the same body, which would reach more than the user agreed to.
    data = {k: v for k, v in data.items() if k not in TARGETS}
    body = {**data, "entity_id": entity_id}
    changed = await _call("POST", f"/services/{domain}/{service}", token, url, body)
    return {"done": f"{domain}.{service}", "changed": [_short(s) for s in changed][:20]}


def _s(description: str) -> dict:
    return {"type": "string", "description": description}


INTEGRATION = Integration(
    label="Home Assistant",
    can_write=True,
    admin_url=True,
    category="home",
    icon="home",
    texts={
        "en": {
            "description": "Lights, switches, heating and sensors: read their state and control them.",
            "how_to": "In Home Assistant: your profile, Security, Long-lived access tokens, Create token. Paste it here.",
            "url_hint": "Where Sparq's server reaches Home Assistant, e.g. http://192.168.1.10:8123 (an IP address "
                        "works better than homeassistant.local). Changing it logs users out.",
            "placeholder": "Long-lived access token",
        },
        "nl": {
            "description": "Lampen, schakelaars, verwarming en sensoren: status lezen en bedienen.",
            "how_to": "In Home Assistant: je profiel, Beveiliging, Langlevende toegangstokens, Token aanmaken. "
                      "Plak het hier.",
            "url_hint": "Waar de Sparq-server Home Assistant bereikt, bijv. http://192.168.1.10:8123 (een IP-adres "
                        "werkt beter dan homeassistant.local). Wijzigen logt gebruikers uit.",
            "placeholder": "Langlevend toegangstoken",
        },
    },
    token_url="{url}/profile/security",
    tools=[
        Tool("list_entities", "Devices and sensors in Home Assistant, with their ids and current state.",
             {"domain": _s("Optional: only this kind, like light, switch, climate, sensor, cover."),
              "query": _s("Optional: text to search in names, like kitchen.")}, [], True, list_entities),
        Tool("get_state", "The full state of one device or sensor.",
             {"entity_id": _s("Like light.kitchen, from list_entities.")}, ["entity_id"], True, get_state),
        Tool("call_service", "Control one device: call a service of its own domain on it, like light turn_on, "
             "switch turn_off, climate set_temperature, cover open_cover. Locks and alarms can't be controlled.",
             {"domain": _s("Like light."), "service": _s("Like turn_on."),
              "entity_id": _s("The device, from list_entities."),
              "data": {"type": "object", "description": "Optional extra data, like {\"brightness_pct\": 50} "
                                                         "or {\"temperature\": 20}."}},
             ["domain", "service", "entity_id"], False, call_service),
    ],
)
