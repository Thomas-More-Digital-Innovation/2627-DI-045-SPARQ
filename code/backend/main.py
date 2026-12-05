"""Sparq backend. Run with ``python main.py``; the frontend talks to it on port 7860."""

import os
import sys
from pathlib import Path

from dotenv import load_dotenv

# Before the Pipecat imports, so its own PIPECAT_* variables are picked up too.
load_dotenv(Path(__file__).parent / ".env", override=True)

from loguru import logger
from pipecat.runner.run import app, main

from app import admin, agents, auth
from app.guard import RequireLogin
from app.bot import bot  # noqa: F401 - the runner looks up `bot` in this module
from app.config import load_config
from app.db import init_db

if __name__ == "__main__":
    try:
        config = load_config()
    except ValueError as e:
        sys.exit(str(e))
    if not os.getenv("PIPECAT_ALLOWED_ORIGINS", "").strip():
        # Empty means "*", and with login cookies any site could then call the API.
        sys.exit("PIPECAT_ALLOWED_ORIGINS is empty: list the frontend origins, see .env.example")
    logger.info(f"STT={config.stt.provider} LLM={config.llm.provider} TTS={config.tts.provider}")
    init_db()
    app.include_router(auth.router)
    app.include_router(admin.router)
    app.include_router(agents.router)
    app.add_middleware(RequireLogin)
    sys.argv[1:1] = ["-t", "webrtc"]  # the only transport this bot supports
    main()
