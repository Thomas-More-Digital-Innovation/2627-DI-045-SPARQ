"""Sparq backend. Run with ``python main.py`` and open http://localhost:7860."""

import sys
from pathlib import Path

from dotenv import load_dotenv

# Before the Pipecat imports, so its own PIPECAT_* variables are picked up too.
load_dotenv(Path(__file__).parent / ".env", override=True)

from loguru import logger
from pipecat.runner.run import main

from app.bot import bot, preload_local_models  # the runner looks up `bot` in this module
from app.config import load_config

if __name__ == "__main__":
    try:
        config = load_config()
    except ValueError as e:
        sys.exit(str(e))
    logger.info(f"STT={config.stt.provider} LLM={config.llm.provider} TTS={config.tts.provider}")
    preload_local_models(config)
    sys.argv[1:1] = ["-t", "webrtc"]  # the only transport this bot supports
    main()
