"""What goes wrong with an AI service during a session, told to the user: which service, why, and
(for a limit) when it works again. The provider's own text stays in the logs: it may hold account
details. The frontend has a text per reason (t.talk.problems in src/i18n.ts)."""

import re

from pipecat.frames.frames import ErrorFrame
from pipecat.processors.frameworks.rtvi import RTVIProcessor
import pipecat.processors.frameworks.rtvi.models as RTVI
from pipecat.services.llm_service import LLMService
from pipecat.services.stt_service import STTService
from pipecat.services.tts_service import TTSService
from pipecat.utils.errors import ErrorCategory

from app.providers import PROVIDERS, Settings

KINDS = {"llm": LLMService, "stt": STTService, "tts": TTSService}
REASONS = {
    ErrorCategory.AUTHENTICATION: "key",
    ErrorCategory.AUTHORIZATION: "access",
    ErrorCategory.INVALID_REQUEST: "settings",
    ErrorCategory.RATE_LIMIT: "busy",
    ErrorCategory.QUOTA: "credit",
    ErrorCategory.CONNECTIVITY: "offline",
    ErrorCategory.SERVER: "down",
    ErrorCategory.CONTENT_FILTERED: "refused",
}
_WAIT = re.compile(r"try again in ((?:\d+(?:\.\d+)?(?:ms|h|m|s))+)", re.I)
_SECONDS = {"h": 3600, "m": 60, "s": 1, "ms": 0.001}


def reason(error: str, category: ErrorCategory | None) -> str:
    text = error.lower()
    # Several providers use 429 ("too many requests") for an empty account and a daily limit too.
    if re.search(r"quota|insufficient.{0,20}(credit|balance|funds)|credit balance", text):
        return "credit"
    if category == ErrorCategory.RATE_LIMIT and re.search(r"per day|\b[rt]pd\b|daily", text):
        return "daily"
    if "no audio" in text:
        return "silent"
    # Pipecat doesn't recognise the SDKs' own connection errors (Ollama that isn't running).
    if category in (None, ErrorCategory.UNKNOWN) and re.search(
            r"connection (error|refused)|cannot connect|connect call failed|timed? ?out", text):
        return "offline"
    return REASONS.get(category, "unknown")


def wait_seconds(error: str) -> int | None:
    """"Please try again in 14m24s" -> 864."""
    if not (found := _WAIT.search(error)):
        return None
    parts = re.findall(r"(\d+(?:\.\d+)?)(ms|h|m|s)", found[1].lower())
    return max(1, round(sum(float(n) * _SECONDS[unit] for n, unit in parts)))


class ProblemReporter(RTVIProcessor):
    """Sends the browser a problem it can explain, instead of the provider's raw error text."""

    def __init__(self, services: dict[str, Settings], **kwargs):
        super().__init__(**kwargs)
        self._services = services

    async def _send_error_frame(self, frame: ErrorFrame):
        if frame.category == ErrorCategory.APPLICATION:
            return  # an action (tool) that failed: the agent says so itself
        kind = next((k for k, cls in KINDS.items() if isinstance(frame.processor, cls)), None)
        settings = self._services.get(kind)
        provider = PROVIDERS[kind][settings.provider] if settings else None
        await self.push_transport_message(RTVI.ServerMessage(data={
            "type": "problem",
            "kind": kind,
            "service": provider.label if provider else None,
            "model": (settings.model or provider.default_model) if provider and provider.model else None,
            "reason": reason(frame.error, frame.category),
            "wait": wait_seconds(frame.error),
        }), exclude_none=False)
