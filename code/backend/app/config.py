"""Configuration, read from environment variables (see .env.example)."""

import os
from dataclasses import dataclass

from pipecat.transcriptions.language import Language

STT_PROVIDERS = ("whisper", "deepgram", "openai", "groq", "cartesia", "elevenlabs")
LLM_PROVIDERS = ("ollama", "anthropic", "openai", "google", "groq")
TTS_PROVIDERS = ("piper", "deepgram", "openai", "cartesia", "elevenlabs")

# These run on your own hardware and need no API key.
LOCAL_PROVIDERS = ("whisper", "ollama", "piper")

DEFAULT_SYSTEM_PROMPT = (
    "You are Sparq, a friendly voice assistant that takes action for the user. "
    "Your replies are spoken aloud: keep them short and conversational, and do not "
    "use markdown, lists or emoji. Use the available tools when they help, and never "
    "claim to have done something that no tool has done."
)


@dataclass(frozen=True)
class ServiceConfig:
    provider: str
    api_key: str
    model: str | None


@dataclass(frozen=True)
class Config:
    stt: ServiceConfig
    llm: ServiceConfig
    tts: ServiceConfig
    tts_voice: str | None
    language: Language
    system_prompt: str
    ollama_base_url: str


def _get(name: str, default: str = "") -> str:
    return os.getenv(name, "").strip() or default


def load_config() -> Config:
    """Build the configuration. Raises a ValueError that lists every problem."""
    errors: list[str] = []

    def service(kind: str, allowed: tuple[str, ...]) -> ServiceConfig:
        provider = _get(f"{kind}_PROVIDER", allowed[0]).lower()
        api_key = ""
        if provider not in allowed:
            errors.append(f"{kind}_PROVIDER must be one of: {', '.join(allowed)}")
        elif provider not in LOCAL_PROVIDERS:
            key_name = f"{provider.upper()}_API_KEY"
            api_key = _get(key_name)
            if not api_key:
                errors.append(f"{key_name} is missing (needed for {kind}_PROVIDER={provider})")
        return ServiceConfig(provider, api_key, _get(f"{kind}_MODEL") or None)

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
        ollama_base_url=_get("OLLAMA_BASE_URL", "http://localhost:11434/v1"),
    )
