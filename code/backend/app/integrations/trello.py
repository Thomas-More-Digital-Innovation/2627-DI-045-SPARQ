"""Trello: the admin sets Sparq's Trello API key once; each user creates their own token
with it (a link in Settings) and pastes it. Reads boards and cards; writes cards."""

import re

import httpx2 as httpx

from app.integrations import Integration, Tool

API = "https://api.trello.com/1"
ID = re.compile(r"^[0-9a-fA-F]{24}$")  # Trello ids: nothing else ends up in a path


def _id(args: dict, name: str) -> str:
    value = str(args.get(name) or "")
    if not ID.fullmatch(value):
        raise ValueError(f"{name} must be a Trello id (24 characters), as returned by the other tools")
    return value


async def _call(method: str, path: str, token: str, key: str | None, **params):
    if not key:
        raise ValueError("An admin has not set the Trello API key yet")
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.request(method, f"{API}{path}", params={"key": key, "token": token, **params})
    if response.status_code in (401, 403):
        raise ValueError("Trello refused the login (the token may have expired or been removed)")
    response.raise_for_status()
    return response.json()


async def list_boards(token, key, args):
    boards = await _call("GET", "/members/me/boards", token, key, filter="open", fields="name")
    return [{"id": b["id"], "name": b["name"]} for b in boards]


async def board_cards(token, key, args):
    lists = await _call("GET", f"/boards/{_id(args, 'board_id')}/lists", token, key,
                        cards="open", card_fields="name,due,desc", fields="name")
    return [{"list_id": li["id"], "list": li["name"],
             "cards": [{"id": c["id"], "name": c["name"], "due": c.get("due"), "description": (c.get("desc") or "")[:200]}
                       for c in li.get("cards", [])]}
            for li in lists]


async def search_cards(token, key, args):
    found = await _call("GET", "/search", token, key, query=str(args.get("query") or "")[:200], modelTypes="cards",
                        cards_limit=20, card_fields="name,due,idList", card_board="true", board_fields="name")
    return [{"id": c["id"], "name": c["name"], "due": c.get("due"), "list_id": c.get("idList"),
             "board": (c.get("board") or {}).get("name")} for c in found.get("cards", [])]


async def create_card(token, key, args):
    params = {"idList": _id(args, "list_id"), "name": str(args.get("name") or "")[:500]}
    if args.get("description"):
        params["desc"] = str(args["description"])[:5000]
    if args.get("due"):
        params["due"] = str(args["due"])
    card = await _call("POST", "/cards", token, key, **params)
    return {"created": card["name"], "id": card["id"]}


async def move_card(token, key, args):
    card = await _call("PUT", f"/cards/{_id(args, 'card_id')}", token, key, idList=_id(args, "list_id"))
    return {"moved": card["name"]}


async def add_comment(token, key, args):
    await _call("POST", f"/cards/{_id(args, 'card_id')}/actions/comments", token, key, text=str(args.get("text") or "")[:5000])
    return {"commented": True}


def _s(description: str) -> dict:
    return {"type": "string", "description": description}


INTEGRATION = Integration(
    label="Trello",
    can_write=True,
    admin_key=True,
    category="planning",
    icon="board",
    texts={
        "en": {
            "description": "Boards, lists and cards: read, create, move and comment.",
            "how_to": "Click the link, allow Sparq, and paste the token Trello shows.",
            "admin_key_hint": "From a Trello Power-Up: trello.com/power-ups/admin, your Power-Up, API key. "
                              "Users create their token with it.",
        },
        "nl": {
            "description": "Borden, lijsten en kaarten: lezen, aanmaken, verplaatsen en reageren.",
            "how_to": "Klik op de link, geef Sparq toegang, en plak het token dat Trello toont.",
            "admin_key_hint": "Van een Trello Power-Up: trello.com/power-ups/admin, je Power-Up, API key. "
                              "Gebruikers maken er hun token mee.",
        },
    },
    token_url="https://trello.com/1/authorize?expiration=never&name=Sparq&scope=read,write&response_type=token&key={key}",
    tools=[
        Tool("list_boards", "The user's open Trello boards, with their ids.", {}, [], True, list_boards),
        Tool("board_cards", "The lists of a Trello board, each with its open cards (ids, names, due dates).",
             {"board_id": _s("Board id, from list_boards.")}, ["board_id"], True, board_cards),
        Tool("search_cards", "Search the user's Trello cards by text.",
             {"query": _s("What to search for.")}, ["query"], True, search_cards),
        Tool("create_card", "Create a card in a Trello list.",
             {"list_id": _s("List id, from board_cards."), "name": _s("Card title."),
              "description": _s("Optional description."), "due": _s("Optional due date, ISO 8601.")},
             ["list_id", "name"], False, create_card),
        Tool("move_card", "Move a Trello card to another list.",
             {"card_id": _s("Card id."), "list_id": _s("Id of the list to move it to.")},
             ["card_id", "list_id"], False, move_card),
        Tool("add_comment", "Add a comment to a Trello card.",
             {"card_id": _s("Card id."), "text": _s("The comment.")}, ["card_id", "text"], False, add_comment),
    ],
)
