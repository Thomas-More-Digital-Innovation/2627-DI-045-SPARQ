"""Configuration, read from environment variables (see .env.example)."""

import os
from dataclasses import dataclass

from pipecat.transcriptions.language import Language

STT_PROVIDERS = ("whisper", "deepgram", "openai", "groq", "cartesia", "elevenlabs")
LLM_PROVIDERS = ("ollama", "anthropic", "openai", "google", "groq")
TTS_PROVIDERS = ("piper", "deepgram", "openai", "cartesia", "elevenlabs")

# These run in docker-compose.ai.yml and need no API key, only a URL.
LOCAL_PROVIDERS = ("whisper", "ollama", "piper")
LOCAL_URLS = {
    "whisper": "http://host.docker.internal:8000/v1",
    "ollama": "http://host.docker.internal:11434/v1",
    "piper": "http://host.docker.internal:5002",
}

DEFAULT_SYSTEM_PROMPT = (
    "You are Sparq, the user's personal assistant and sparring partner. You think along: "
    "ask a good question when something is unclear, offer another angle, and help the "
    "user weigh options and make decisions, without taking the decision away from them. "
    "You also help with planning and everyday matters. "
    "Your replies are spoken aloud: keep them short and conversational, and do not "
    "use markdown, lists or emoji. Use the available tools when they help, and never "
    "claim to have done something that no tool has done."
)


# The languages a user can pick in the app; the first is the default. The name is how
# the LLM is told what to speak (a name, not a code it might read out).
# To add a language: add it here and to PIPER_VOICES (or set TTS_VOICE_<CODE>),
# and add its texts to the frontend (src/i18n.ts).
LANGUAGES = {"en": "English", "nl": "Dutch"}
DEFAULT_LANGUAGE = next(iter(LANGUAGES))
# Keep in sync with VOICES of the tts service in docker-compose.ai.yml.
PIPER_VOICES = {"en": "en_US-lessac-medium", "nl": "nl_NL-pim-medium"}


def language_name(code: str) -> str:
    return LANGUAGES[code]


@dataclass(frozen=True)
class ServiceConfig:
    provider: str
    api_key: str
    model: str | None
    url: str | None  # local providers only


@dataclass(frozen=True)
class Config:
    stt: ServiceConfig
    llm: ServiceConfig
    tts: ServiceConfig
    voices: dict[str, str | None]  # language code -> TTS voice
    system_prompt: str


def _get(name: str, default: str = "") -> str:
    return os.getenv(name, "").strip() or default


def load_config() -> Config:
    """Build the configuration. Raises a ValueError that lists every problem."""
    errors: list[str] = []

    def service(kind: str, allowed: tuple[str, ...]) -> ServiceConfig:
        provider = _get(f"{kind}_PROVIDER", allowed[0]).lower()
        api_key, url = "", None
        if provider not in allowed:
            errors.append(f"{kind}_PROVIDER must be one of: {', '.join(allowed)}")
        elif provider in LOCAL_PROVIDERS:
            url = _get(f"{provider.upper()}_BASE_URL", LOCAL_URLS[provider])
        else:
            key_name = f"{provider.upper()}_API_KEY"
            api_key = _get(key_name)
            if not api_key:
                errors.append(f"{key_name} is missing (needed for {kind}_PROVIDER={provider})")
        return ServiceConfig(provider, api_key, _get(f"{kind}_MODEL") or None, url)

    stt = service("STT", STT_PROVIDERS)
    llm = service("LLM", LLM_PROVIDERS)
    tts = service("TTS", TTS_PROVIDERS)

    voices: dict[str, str | None] = {}
    for code in LANGUAGES:
        Language(code)  # a typo in LANGUAGES fails at startup, not in a session
        name = f"TTS_VOICE_{code.upper()}"
        default = PIPER_VOICES.get(code) if tts.provider == "piper" else None
        voices[code] = _get(name) or default
        if voices[code] is None and tts.provider != "openai":
            errors.append(f"{name} is missing (needed for TTS_PROVIDER={tts.provider})")

    if errors:
        raise ValueError("Invalid configuration, check .env:\n  - " + "\n  - ".join(errors))

    return Config(
        stt=stt,
        llm=llm,
        tts=tts,
        voices=voices,
        system_prompt=_get("SYSTEM_PROMPT", DEFAULT_SYSTEM_PROMPT),
    )
