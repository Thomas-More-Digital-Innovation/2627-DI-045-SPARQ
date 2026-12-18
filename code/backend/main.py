"""Sparq backend. Run with ``python main.py``; the frontend talks to it on port 7860."""

import os
import sys
from pathlib import Path

from dotenv import load_dotenv

# Before the Pipecat imports, so its own PIPECAT_* variables are picked up too.
load_dotenv(Path(__file__).parent / ".env", override=True)

from pipecat.runner.run import app, main

from app import admin, agents, apps, auth, connectors, conversations, expiry, usage, vault
from app.guard import RequireLogin
from app.bot import bot, private_logs  # noqa: F401 - the runner looks up `bot` in this module
from app.db import init_db

if __name__ == "__main__":
    vault.check()
    if not os.getenv("PIPECAT_ALLOWED_ORIGINS", "").strip():
        # Empty means "*", and with login cookies any site could then call the API.
        sys.exit("PIPECAT_ALLOWED_ORIGINS is empty: list the frontend origins, see .env.example")
    if init_db():
        connectors.seed_local()
    app.include_router(auth.router)
    app.include_router(admin.router)
    app.include_router(agents.router)
    app.include_router(connectors.router)
    app.include_router(conversations.router)
    app.include_router(apps.router)
    app.include_router(expiry.router)
    app.include_router(usage.router)
    # The runner sets DEBUG logging when it starts; this runs after that, before any session.
    app.router.add_event_handler("startup", private_logs)
    app.add_middleware(RequireLogin)
    sys.argv[1:1] = ["-t", "webrtc"]  # the only transport this bot supports
    main()
