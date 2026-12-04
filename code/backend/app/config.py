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


# How the LLM is told which language to speak: a name, not a code it might read out.
LANGUAGE_NAMES = {"nl": "Dutch", "en": "English", "de": "German", "fr": "French"}


def language_name(language: Language) -> str:
    return LANGUAGE_NAMES.get(language.value, language.value)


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
    tts_voice: str | None
    language: Language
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

    voice = _get("TTS_VOICE") or None
    if voice is None and tts.provider != "openai":
        errors.append(f"TTS_VOICE is missing (needed for TTS_PROVIDER={tts.provider})")

    language = Language.NL
    try:
        language = Language(_get("LANGUAGE", "nl"))
    except ValueError:
        errors.append("LANGUAGE is not a known language code (e.g. nl, en)")

    if errors:
        raise ValueError("Invalid configuration, check .env:\n  - " + "\n  - ".join(errors))

    return Config(
        stt=stt,
        llm=llm,
        tts=tts,
        tts_voice=voice,
        language=language,
        system_prompt=_get("SYSTEM_PROMPT", DEFAULT_SYSTEM_PROMPT),
    )
