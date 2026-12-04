"""Create a user from the command line (the first admin). Admins can add others in the app.

    python -m app.cli create-user jan@example.com Jan Jansen [--admin]
    (in Docker: docker compose exec backend python -m app.cli create-user ...)
"""

import argparse
import getpass
import sys

from app.auth import create_user
from app.db import init_db

if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-user")
    create.add_argument("email")
    create.add_argument("first_name")
    create.add_argument("last_name")
    create.add_argument("--admin", action="store_true")
    args = parser.parse_args()

    if not (0 < len(args.first_name) <= 100 and 0 < len(args.last_name) <= 100):
        sys.exit("Names must be 1-100 characters")
    password = getpass.getpass("Password: ")
    if password != getpass.getpass("Repeat password: "):
        sys.exit("Passwords do not match")
    init_db()
    try:
        user = create_user(args.email, password, args.first_name, args.last_name, args.admin)
    except ValueError as e:
        sys.exit(str(e))
    print(f"Created {user.email}{' (admin)' if user.is_admin else ''}")
