"""Create a user. There is no public sign-up.

    python -m app.cli create-user jan@example.com Jan Jansen [--admin]
    (in Docker: docker compose exec backend python -m app.cli create-user ...)
"""

import argparse
import getpass
import sys

from sqlalchemy import select

from app.auth import hash_password
from app.db import Session, User, init_db

MIN_PASSWORD = 12


def create_user(email: str, first_name: str, last_name: str, is_admin: bool):
    email = email.strip().lower()
    if "@" not in email:
        sys.exit("Not a valid email address")
    if len(email) > 254 or not 0 < len(first_name) <= 100 or not 0 < len(last_name) <= 100:
        sys.exit("Email max 254, names 1-100 characters")
    password = getpass.getpass("Password: ")
    if len(password) < MIN_PASSWORD:
        sys.exit(f"Password must be at least {MIN_PASSWORD} characters")
    if password != getpass.getpass("Repeat password: "):
        sys.exit("Passwords do not match")

    init_db()
    with Session() as db:
        if db.scalar(select(User).where(User.email == email)):
            sys.exit(f"{email} already exists")
        db.add(User(email=email, password_hash=hash_password(password),
                    first_name=first_name, last_name=last_name, is_admin=is_admin))
        db.commit()
    print(f"Created {email}{' (admin)' if is_admin else ''}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-user")
    create.add_argument("email")
    create.add_argument("first_name")
    create.add_argument("last_name")
    create.add_argument("--admin", action="store_true")
    args = parser.parse_args()
    create_user(args.email, args.first_name, args.last_name, args.admin)
