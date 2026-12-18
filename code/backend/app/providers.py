"""The Pipecat services an admin can set up as a connector, and how each is built.

To add a provider: add an entry below (its Pipecat class, and which fields it needs).
If Pipecat needs an extra package for it, add its extra to requirements.txt.
The admin screen in the frontend is built from this catalog (GET /admin/connectors/providers).
"""

import importlib
from dataclasses import dataclass, field

import aiohttp
from pipecat.transcriptions.language import Language

from app.config import LANGUAGES, PIPER_VOICES, VOICE_RULES, language_name
from app.turns import voice_only

KINDS = ("llm", "stt", "tts")


@dataclass(frozen=True)
class Provider:
    label: str
    service: str  # "module:Class" within pipecat.services
    key: bool = True  # needs an API key
    url: str | None = None  # name of the URL parameter, when a URL can be set
    url_required: bool = False
    default_url: str | None = None
    model: bool = True  # models can be set (allowed per connector, chosen per agent)
    default_model: str | None = None  # None: Pipecat's default
    language: bool = True  # STT/TTS: give the session language
    voices: dict[str, str] | None = field(default=None)  # TTS: default voice per language, if any
    fixed: dict = field(default_factory=dict)  # always passed to the service
    extra: dict = field(default_factory=dict)  # always added to each request (Pipecat Settings.extra)
    http: bool = False  # needs an aiohttp session
    judges_turns: bool = True  # LLM: also judges whether the user was finished (app.turns)


def _openai_compatible(label: str, module: str, cls: str) -> Provider:
    return Provider(label, f"{module}.llm:{cls}", url="base_url")


# Docker's host address: the local AI of docker-compose.ai.yml.
HOST = "http://host.docker.internal"

# How long to wait for the transcript after the user's last word. Pipecat's own values (0.35-0.8 s)
# assume its shorter VAD stop_secs: with ours (app.bot) no time was left, and after a pause the agent
# answered before the rest had arrived. No delay for the services below that use it: they say when
# a transcript is final, which ends the wait. (Cartesia doesn't: it gets just enough.)
STT_WAIT = {"ttfs_p99_latency": 1.5}

PROVIDERS: dict[str, dict[str, Provider]] = {
    "llm": {
        # No thinking first: a spoken reply can't wait for it (qwen3.5:9b: 16 s with, 1 s without).
        # Models that can't think ignore it.
        "ollama": Provider("Ollama (local)", "ollama.llm:OLLamaLLMService", key=False, url="base_url", url_required=True,
                           default_url=f"{HOST}:11434/v1", default_model="qwen3.5:9b",
                           extra={"reasoning_effort": "none"}, judges_turns=False),
        "anthropic": Provider("Anthropic", "anthropic.llm:AnthropicLLMService", default_model="claude-opus-5-5"),
        "openai": _openai_compatible("OpenAI (or compatible)", "openai", "OpenAILLMService"),
        "google": Provider("Google Gemini", "google.llm:GoogleLLMService"),
        "azure": Provider("Azure OpenAI", "azure.llm:AzureLLMService", url="endpoint", url_required=True),
        "groq": _openai_compatible("Groq", "groq", "GroqLLMService"),
        "mistral": _openai_compatible("Mistral", "mistral", "MistralLLMService"),
        "deepseek": _openai_compatible("DeepSeek", "deepseek", "DeepSeekLLMService"),
        "xai": _openai_compatible("xAI Grok", "xai", "GrokLLMService"),
        "openrouter": _openai_compatible("OpenRouter", "openrouter", "OpenRouterLLMService"),
        "together": _openai_compatible("Together AI", "together", "TogetherLLMService"),
        "fireworks": _openai_compatible("Fireworks AI", "fireworks", "FireworksLLMService"),
        "cerebras": _openai_compatible("Cerebras", "cerebras", "CerebrasLLMService"),
        "perplexity": _openai_compatible("Perplexity", "perplexity", "PerplexityLLMService"),
        "sambanova": _openai_compatible("SambaNova", "sambanova", "SambaNovaLLMService"),
        "nvidia": _openai_compatible("NVIDIA NIM", "nvidia", "NvidiaLLMService"),
        "nebius": _openai_compatible("Nebius", "nebius", "NebiusLLMService"),
        "qwen": _openai_compatible("Qwen (Alibaba)", "qwen", "QwenLLMService"),
    },
    "stt": {
        # Speaches (faster-whisper) speaks the OpenAI transcription API.
        "whisper": Provider("Whisper (local)", "openai.stt:OpenAISTTService", key=False, url="base_url", url_required=True,
                            default_url=f"{HOST}:8000/v1", default_model="Systran/faster-whisper-small",
                            fixed={"api_key": "local"}),
        "openai": Provider("OpenAI", "openai.stt:OpenAISTTService", url="base_url"),
        "deepgram": Provider("Deepgram", "deepgram.stt:DeepgramSTTService", fixed=STT_WAIT),
        "assemblyai": Provider("AssemblyAI", "assemblyai.stt:AssemblyAISTTService", fixed=STT_WAIT),
        "groq": Provider("Groq", "groq.stt:GroqSTTService"),
        "cartesia": Provider("Cartesia", "cartesia.stt:CartesiaSTTService", fixed={"ttfs_p99_latency": 1.1}),
        "elevenlabs": Provider("ElevenLabs", "elevenlabs.stt:ElevenLabsRealtimeSTTService", fixed=STT_WAIT),
        "gladia": Provider("Gladia", "gladia.stt:GladiaSTTService"),
        "soniox": Provider("Soniox", "soniox.stt:SonioxSTTService", fixed=STT_WAIT),
    },
    "tts": {
        "piper": Provider("Piper (local)", "piper.tts:PiperHttpTTSService", key=False, url="base_url", url_required=True,
                          default_url=f"{HOST}:5002/synthesize", model=False, voices=PIPER_VOICES,
                          language=False, http=True),
        "openai": Provider("OpenAI", "openai.tts:OpenAITTSService", url="base_url", language=False,
                           voices={code: "alloy" for code in LANGUAGES}),
        # Deepgram: model and language are part of the voice name (aura-2-thalia-en).
        "deepgram": Provider("Deepgram", "deepgram.tts:DeepgramTTSService", model=False, language=False),
        "cartesia": Provider("Cartesia", "cartesia.tts:CartesiaTTSService"),
        "elevenlabs": Provider("ElevenLabs", "elevenlabs.tts:ElevenLabsTTSService"),
        "rime": Provider("Rime", "rime.tts:RimeTTSService"),
        "inworld": Provider("Inworld", "inworld.tts:InworldTTSService"),
        "groq": Provider("Groq", "groq.tts:GroqTTSService"),
        "xai": Provider("xAI", "xai.tts:XAITTSService"),
    },
}


def catalog() -> dict:
    """For the admin screen: per kind, which providers and which fields each needs."""
    return {
        kind: [
            {
                "id": pid,
                "label": p.label,
                "key": p.key,
                "url": p.url is not None,
                "url_required": p.url_required,
                "default_url": p.default_url,
                "voices": p.voices if kind == "tts" else None,
                "model": p.model,
                "default_model": p.default_model,
                "needs_voices": kind == "tts" and p.voices is None,
            }
            for pid, p in providers.items()
        ]
        for kind, providers in PROVIDERS.items()
    }


@dataclass(frozen=True)
class Settings:
    """A connector as the bot needs it: with the API key decrypted."""

    provider: str
    api_key: str | None = field(repr=False)  # never in logs
    url: str | None
    model: str | None  # None: the provider's default
    voice: str | None  # TTS; None: the provider's default for the language


# Per model family, whichever provider hosts it: what each request adds (over the provider's).
# gpt-oss always reasons first (it can't be turned off): low is enough for a spoken reply.
MODEL_EXTRA = {"gpt-oss": {"reasoning_effort": "low"}}


def _extra(p: Provider, model: str | None) -> dict | None:
    extra = dict(p.extra)
    for family, values in MODEL_EXTRA.items():
        if model and family in model:
            extra.update(values)
    return extra or None


def _given(**values):
    """Drop unset values so the Pipecat default applies."""
    return {name: value for name, value in values.items() if value is not None}


def model_name(kind: str, settings: Settings) -> str | None:
    """None: the provider's own default, or it has no models."""
    p = PROVIDERS[kind][settings.provider]
    return (settings.model or p.default_model) if p.model else None


def create(kind: str, settings: Settings, language: str, http: aiohttp.ClientSession,
           system_prompt: str | None = None, rules: str = VOICE_RULES,
           max_tokens: int | None = None, meter=None):
    """Build the Pipecat service for one session. Imported here: only what is used is loaded.
    meter: counts what the service uses (app.usage.Meter)."""
    p = PROVIDERS[kind][settings.provider]
    module, cls = p.service.split(":")
    Service = getattr(importlib.import_module(f"pipecat.services.{module}"), cls)
    if kind == "stt":
        Service = voice_only(Service)

    options = dict(p.fixed)
    if p.key:
        options["api_key"] = settings.api_key
    if p.url and (url := settings.url or p.default_url):
        options[p.url] = url
    if meter:
        options["metrics"] = meter(settings.provider, model_name(kind, settings))
    if p.http:
        options["aiohttp_session"] = http

    model = model_name(kind, settings)
    values = {"model": model, "extra": _extra(p, model) if kind == "llm" else None}
    if kind == "llm":
        values["max_tokens"] = max_tokens
        values["system_instruction"] = (
            f"{system_prompt}\n\n{rules}\n\n"
            f"Always speak {language_name(language)}, also when instructions are in another language."
        )
    elif p.language:
        values["language"] = Language(language)
    if kind == "tts":
        values["voice"] = settings.voice or (p.voices or {}).get(language)
        if not values["voice"]:
            raise ValueError(f"No {language_name(language)} voice set for this TTS connector")
    return Service(**options, settings=Service.Settings(**_given(**values)))
