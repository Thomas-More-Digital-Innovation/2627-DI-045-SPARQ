"""Create a user from the command line (the first admin), or set a forgotten password (also an
admin's own, when no one can log in). Admins can add others, and reset theirs, in the app.

    python -m app.cli create-user jan@example.com Jan Jansen [--admin]
    python -m app.cli reset-password jan@example.com
    (in Docker: docker compose exec backend python -m app.cli ...)
"""

import argparse
import getpass
import sys

from sqlalchemy import select

from app.auth import create_user, set_password
from app.db import Session, User, init_db


def new_password() -> str:
    password = getpass.getpass("Password: ")
    if password != getpass.getpass("Repeat password: "):
        sys.exit("Passwords do not match")
    return password


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-user")
    create.add_argument("email")
    create.add_argument("first_name")
    create.add_argument("last_name")
    create.add_argument("--admin", action="store_true")
    reset = commands.add_parser("reset-password", help="every login session of the user ends")
    reset.add_argument("email")
    args = parser.parse_args()

    if args.command == "reset-password":
        init_db()
        with Session() as db:
            user = db.scalar(select(User).where(User.email == args.email.strip().lower()))
        if not user:
            sys.exit(f"No user {args.email}")
        try:
            set_password(user.id, new_password())
        except ValueError as e:
            sys.exit(str(e))
        print(f"New password set for {user.email}; their sessions have ended")
        sys.exit()

    if not (0 < len(args.first_name) <= 100 and 0 < len(args.last_name) <= 100):
        sys.exit("Names must be 1-100 characters")
    password = new_password()
    init_db()
    try:
        user = create_user(args.email, password, args.first_name, args.last_name, args.admin)
    except ValueError as e:
        sys.exit(str(e))
    print(f"Created {user.email}{' (admin)' if user.is_admin else ''}")
