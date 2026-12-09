"""Keys and tokens that expire: admins (and users, for their own app tokens) may say when
one stops working. From WARN_DAYS before that date, home shows what to replace.

Admins see their AI connectors' API keys and the app connectors' keys, shared tokens and
client secrets; everyone sees the tokens they entered themselves (Settings). OAuth logins
renew themselves, so they never show here.
"""

from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.auth import current_user
from app.db import App, AppLogin, Connector, Session, User

WARN_DAYS = 7

router = APIRouter()


def _item(where: str, item_id: int, name: str, expires_on: date, kind: str | None = None) -> dict:
    return {"where": where, "id": item_id, "name": name, "kind": kind, "expires_on": expires_on}


@router.get("/api/expiring")
def expiring(user: User = Depends(current_user)):
    """What expires within WARN_DAYS, or has expired, soonest first.
    where: "connector" (AI connector), "app" (app connector, admins) or "login" (your own token)."""
    until = date.today() + timedelta(days=WARN_DAYS)
    items = []
    with Session() as db:
        if user.is_admin:
            for c in db.scalars(select(Connector).where(Connector.key_expires_on <= until)):
                items.append(_item("connector", c.id, c.name, c.key_expires_on, c.kind))
            for a in db.scalars(select(App).where(App.key_expires_on <= until)):
                items.append(_item("app", a.id, a.name, a.key_expires_on, a.kind))
        mine = db.execute(
            select(App, AppLogin.expires_on).join(AppLogin, AppLogin.app_id == App.id)
            .where(AppLogin.user_id == user.id, App.auth == "token", AppLogin.expires_on <= until)
        ).all()
        for a, expires_on in mine:
            items.append(_item("login", a.id, a.name, expires_on, a.kind))
    return sorted(items, key=lambda i: i["expires_on"])
