"""Create the Pipecat STT, LLM and TTS services selected in the configuration.

To add a provider: add it to the tuple in config.py, add a case here, and add its
Pipecat extra to requirements.txt. Imports are local so only the selected
providers are loaded.
"""

import aiohttp
from pipecat.services.llm_service import LLMService
from pipecat.services.stt_service import STTService
from pipecat.services.tts_service import TTSService

from app.config import Config, language_name


def _given(**settings):
    """Drop unset values so the Pipecat default applies."""
    return {name: value for name, value in settings.items() if value is not None}


def create_stt(config: Config) -> STTService:
    match config.stt.provider:
        case "deepgram":
            from pipecat.services.deepgram.stt import DeepgramSTTService as Service
        case "openai":
            from pipecat.services.openai.stt import OpenAISTTService as Service
        case "groq":
            from pipecat.services.groq.stt import GroqSTTService as Service
        case "cartesia":
            from pipecat.services.cartesia.stt import CartesiaSTTService as Service
        case "elevenlabs":
            from pipecat.services.elevenlabs.stt import ElevenLabsRealtimeSTTService as Service
        case "whisper":
            # Speaches (faster-whisper) speaks the OpenAI transcription API.
            from pipecat.services.openai.stt import OpenAISTTService

            return OpenAISTTService(
                api_key="local",
                base_url=config.stt.url,
                settings=OpenAISTTService.Settings(
                    model=config.stt.model or "Systran/faster-whisper-small",
                    language=config.language,
                ),
            )
        case other:
            raise ValueError(f"Unknown STT provider: {other}")

    settings = Service.Settings(**_given(model=config.stt.model, language=config.language))
    return Service(api_key=config.stt.api_key, settings=settings)


def create_llm(config: Config) -> LLMService:
    model = config.llm.model
    options = {"api_key": config.llm.api_key}
    match config.llm.provider:
        case "anthropic":
            from pipecat.services.anthropic.llm import AnthropicLLMService as Service

            # Pipecat picks the lowest thinking setting per model, which suits voice.
            model = model or "claude-opus-5-5"
        case "openai":
            from pipecat.services.openai.llm import OpenAILLMService as Service
        case "google":
            from pipecat.services.google.llm import GoogleLLMService as Service
        case "groq":
            from pipecat.services.groq.llm import GroqLLMService as Service
        case "ollama":
            from pipecat.services.ollama.llm import OLLamaLLMService as Service

            model = model or "qwen2.5:3b"  # keep in sync with docker-compose.ai.yml
            options = {"base_url": config.llm.url}
        case other:
            raise ValueError(f"Unknown LLM provider: {other}")

    prompt = (
        f"{config.system_prompt}\n\nAlways speak {language_name(config.language)}, "
        "also when instructions are in another language."
    )
    settings = Service.Settings(**_given(model=model, system_instruction=prompt))
    return Service(**options, settings=settings)


def create_tts(config: Config, http: aiohttp.ClientSession) -> TTSService:
    model = config.tts.model
    language = config.language
    match config.tts.provider:
        case "deepgram":
            from pipecat.services.deepgram.tts import DeepgramTTSService as Service

            model = language = None  # both are part of the voice name
        case "openai":
            from pipecat.services.openai.tts import OpenAITTSService as Service

            language = None  # detected from the text
        case "cartesia":
            from pipecat.services.cartesia.tts import CartesiaTTSService as Service
        case "elevenlabs":
            from pipecat.services.elevenlabs.tts import ElevenLabsTTSService as Service
        case "piper":
            from pipecat.services.piper.tts import PiperHttpTTSService

            return PiperHttpTTSService(
                base_url=f"{config.tts.url}/synthesize",
                aiohttp_session=http,
                settings=PiperHttpTTSService.Settings(voice=config.tts_voice),
            )
        case other:
            raise ValueError(f"Unknown TTS provider: {other}")

    settings = Service.Settings(**_given(model=model, voice=config.tts_voice, language=language))
    return Service(api_key=config.tts.api_key, settings=settings)
