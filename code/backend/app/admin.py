"""Management for admins: list, create, change and delete users."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from starlette.concurrency import run_in_threadpool

from app.auth import LanguageCode, Name, Profile, create_user, current_user, set_password, update_user
from app.config import DEFAULT_LANGUAGE
from app.db import Session, User


def require_admin(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Admins only")
    return user


router = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])


def _row(user: User) -> dict:
    return {"id": user.id, **user.public()}


@router.get("/users")
def list_users():
    with Session() as db:
        return [_row(u) for u in db.scalars(select(User).order_by(User.first_name, User.last_name))]


class NewUser(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=1024)
    first_name: Name
    last_name: Name
    language: LanguageCode = DEFAULT_LANGUAGE
    is_admin: bool = False


@router.post("/users", status_code=201)
async def add_user(body: NewUser):
    try:
        # Hashing the password takes a moment: not on the event loop.
        user = await run_in_threadpool(create_user, **body.model_dump())
    except ValueError as e:
        raise HTTPException(409 if "exists" in str(e) else 422, str(e)) from e
    return _row(user)


class Changes(Profile):
    is_admin: bool | None = None


# Admins cannot demote or delete themselves: there is always at least one admin left.


@router.patch("/users/{user_id}")
def change_user(user_id: int, changes: Changes, admin: User = Depends(require_admin)):
    if user_id == admin.id and changes.is_admin is False:
        raise HTTPException(409, "You cannot remove your own admin rights")
    return {"id": user_id, **update_user(user_id, changes)}


class NewPassword(BaseModel):
    password: str = Field(max_length=1024)


@router.put("/users/{user_id}/password", status_code=204)
async def reset_password(user_id: int, body: NewPassword, admin: User = Depends(require_admin)):
    """An admin sets someone's password (forgotten): every session of theirs ends.
    Your own: in Settings, with your current password."""
    if user_id == admin.id:
        raise HTTPException(409, "Change your own password in Settings")
    try:
        await run_in_threadpool(set_password, user_id, body.password)  # hashing takes a moment
    except ValueError as e:
        raise HTTPException(422, str(e)) from None


@router.delete("/users/{user_id}", status_code=204)
def delete_user(user_id: int, admin: User = Depends(require_admin)):
    if user_id == admin.id:
        raise HTTPException(409, "You cannot delete yourself")
    with Session() as db:
        # Their login sessions go too (ON DELETE CASCADE): they are logged out at once.
        if not db.execute(delete(User).where(User.id == user_id)).rowcount:
            raise HTTPException(404, "User not found")
        db.commit()
