"""Whose turn it is: when the user starts talking (and the agent stops), and when they are done.

Start: Pipecat's defaults start a turn on any voice activity (a cough) and on any transcript, also
of sound the VAD rejected: a streaming STT hears everything, so a TV in the background interrupted
the agent. Here it takes both: a voice nearby (VAD) and real words. And the STT only gets to hear
that voice, so what others say in the background doesn't end up in the user's sentence either.

End: Smart Turn (Pipecat's default) only hears intonation, so a pause after "I'd like to make an
appointment with" counted as finished. So the words count too, in two steps. A sentence that stops
on "with" or "because" gets a few seconds more, without asking any model. Then the LLM judges: it
starts each reply with a marker (never spoken), and on an unfinished sentence the agent stays
silent and waits. Not a local LLM: the long instructions cost it seconds per reply (no GPU in
Docker on a Mac), and a small model doesn't follow them anyway.
"""

import asyncio
import re
import time
from collections import deque

from pipecat.frames.frames import (
    Frame,
    InterimTranscriptionFrame,
    TranscriptionFrame,
    VADUserStartedSpeakingFrame,
    VADUserStoppedSpeakingFrame,
)
from pipecat.processors.frame_processor import FrameDirection
from pipecat.services.stt_service import SegmentedSTTService
from pipecat.turns.user_start import BaseUserTurnStartStrategy, VADUserTurnStartStrategy
from pipecat.turns.user_stop import BaseUserTurnStopStrategy
from pipecat.turns.user_turn_completion import (
    USER_TURN_COMPLETE_MARKER,
    USER_TURN_COMPLETION_INSTRUCTIONS,
    USER_TURN_INCOMPLETE_LONG_MARKER,
    USER_TURN_INCOMPLETE_SHORT_MARKER,
    UserTurnCompletionConfig,
)
from pipecat.turns.user_turn_strategies import (
    FilterIncompleteUserTurnStrategies,
    MergeMode,
    UserTurnStrategies,
    UserTurnStrategiesParams,
)

TRANSCRIPT_DELAY = 3.0  # seconds: how long after the voice stopped its transcript may still arrive
LEAD_IN = 0.9  # seconds of sound before the VAD hears a voice (its start_secs, and a margin)
_SOUNDS = re.compile(r"\([^)]*\)|\[[^\]]*\]|\*[^*]*\*")  # "(coughs)", "[music]": sounds, not words
_WAITING = (USER_TURN_INCOMPLETE_SHORT_MARKER, USER_TURN_INCOMPLETE_LONG_MARKER)
_MARKERS = (USER_TURN_COMPLETE_MARKER, *_WAITING)

MORE_TIME = 2.0  # seconds of patience after a sentence that stops halfway
# Words (per language) a finished sentence hardly ever ends on. Not here: words that also end a
# finished one, such as "op" (bel hem op), "maar" (doe maar) or "to". A word that is missing only
# means that the LLM judges alone; a language that is missing too.
_HALFWAY = {
    "nl": r"met|en|of|want|omdat|doordat|zodat|terwijl|als|de|een|naar|van|voor|te|mijn|jouw|onze|e+h*m*|u+h+m*"
          r"|dus dat|(?:dat|als|omdat|want|en|of) ik|ik (?:wil|wou|zou|moet) (?:eigenlijk|graag|even)",
    "en": r"with|and|or|because|if|the|an?|my|your|our|of|for|from|u+h*m*|e+h*m*|(?:that|if|because|and) i"
          r"|i (?:want|would like|need) to",
}


def stops_halfway(text: str, language: str) -> bool:
    """"I'd like to make an appointment with." (speech recognition adds the full stop itself).
    A question mark it only adds to what sounds like a question: finished."""
    words = re.sub(r"[^\w\s']", " ", text.lower()).strip()
    endings = _HALFWAY.get(language)
    return bool(endings) and not text.rstrip().endswith("?") and bool(re.search(rf"(?:^|\s)(?:{endings})$", words))


# Added to Pipecat's own instructions: small models called a tool on half a sentence, or judged a
# question unfinished after the tool had answered it, and then the user heard nothing at all.
_INSTRUCTIONS = f"""{USER_TURN_COMPLETION_INSTRUCTIONS}

Tools and markers:
- The user's last words are cut off: do not call a tool, respond with only {USER_TURN_INCOMPLETE_SHORT_MARKER}.
- The last message is a tool result: the user's turn was complete and they are waiting for your answer. \
Always respond with {USER_TURN_COMPLETE_MARKER} followed by your reply, never with {USER_TURN_INCOMPLETE_SHORT_MARKER} or {USER_TURN_INCOMPLETE_LONG_MARKER}.
- A full stop at the end means nothing: speech recognition adds it, also to half a sentence."""


def has_words(text: str) -> bool:
    return any(c.isalnum() for c in _SOUNDS.sub("", text))


class _VoiceOnly:
    """For a streaming STT: silence instead of the sound between what the user says."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._voice = False
        # The VAD needs a moment to recognise a voice: what was held back last is still sent
        # then, or the first word would be missing.
        self._held: deque[bytes] = deque()

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        if isinstance(frame, VADUserStartedSpeakingFrame):
            self._voice = True
        elif isinstance(frame, VADUserStoppedSpeakingFrame):
            self._voice = False
        await super().process_frame(frame, direction)

    async def run_stt(self, audio: bytes):
        if self._voice:
            audio = b"".join(self._held) + audio
            self._held.clear()
        else:
            self._held.append(audio)
            most = int(LEAD_IN * self.sample_rate) * 2  # bytes: 16-bit mono
            while sum(map(len, self._held)) > most:
                self._held.popleft()
            audio = bytes(len(audio))  # silence, not nothing: services close a quiet connection
        async for frame in super().run_stt(audio):
            yield frame


def voice_only(service: type) -> type:
    """The STT service class, hearing only the user's voice. A segmented one already does."""
    if issubclass(service, SegmentedSTTService):
        return service
    return type(service.__name__, (_VoiceOnly, service), {})


class VoiceAndWordsStart(BaseUserTurnStartStrategy):
    """Starts the user's turn on words that were said while the VAD heard a voice."""

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self._speaking = False
        self._stopped_at = float("-inf")
        self._turn_open = False

    async def handle_user_turn_started(self):
        self._turn_open = True

    async def handle_user_turn_stopped(self):
        self._turn_open = False

    async def process_frame(self, frame: Frame):
        if isinstance(frame, VADUserStartedSpeakingFrame):
            self._speaking = True
        elif isinstance(frame, VADUserStoppedSpeakingFrame):
            self._speaking = False
            self._stopped_at = time.monotonic()
        elif isinstance(frame, (InterimTranscriptionFrame, TranscriptionFrame)) and not self._turn_open:
            voice = self._speaking or time.monotonic() - self._stopped_at < TRANSCRIPT_DELAY
            if voice and has_words(frame.text):
                await self.report_user_turn_started()
            elif isinstance(frame, TranscriptionFrame):
                # Noise: forget it, or it would be put in front of what the user says next.
                await self.trigger_reset_aggregation()


class HalfwayStop(BaseUserTurnStopStrategy):
    """Agrees that the user is done, unless their last words stop halfway: then MORE_TIME later.
    When they go on in that time, it all becomes one sentence. Works next to the other strategies:
    the turn ends when all agree."""

    def __init__(self, language: str, **kwargs):
        super().__init__(**kwargs)
        self._language = language
        self._speaking = False
        self._text: str | None = None  # transcript since the user last started speaking
        self._timer: asyncio.Task | None = None

    @property
    def decision_scheduled(self) -> bool:
        return self._timer is not None

    async def process_frame(self, frame: Frame):
        if isinstance(frame, VADUserStartedSpeakingFrame):
            self._speaking, self._text = True, None
            await self._stop_timer()
        elif isinstance(frame, VADUserStoppedSpeakingFrame):
            self._speaking = False
            await self._judge()
        elif isinstance(frame, TranscriptionFrame) and has_words(frame.text):
            self._text = frame.text
            if not self._speaking:
                await self._judge()

    async def _judge(self):
        await self._stop_timer()
        if self._text is not None and not stops_halfway(self._text, self._language):
            await self.report_user_turn_stopped()
        else:  # halfway, or no transcript yet (it may never come: it was a cough)
            self._timer = self.create_task(self._wait(), f"{self}::wait")

    async def _wait(self):
        await asyncio.sleep(MORE_TIME)
        self._timer = None
        await self.report_user_turn_stopped()

    async def _stop_timer(self):
        if self._timer:
            timer, self._timer = self._timer, None
            await self.cancel_task(timer)

    async def handle_user_turn_stopped(self):
        self._text = None
        await self._stop_timer()

    async def cleanup(self):
        await super().cleanup()
        await self._stop_timer()


def turn_settings(stt, language: str, llm_judges: bool = True) -> dict:
    """The turn-taking part of LLMUserAggregatorParams, for this STT service."""
    # A segmented STT (Whisper) transcribes only once the voice has stopped: waiting for words
    # would let the agent talk on through the user's whole sentence.
    start = VADUserTurnStartStrategy() if isinstance(stt, SegmentedSTTService) else VoiceAndWordsStart()
    stop = [HalfwayStop(language)]
    strategies = FilterIncompleteUserTurnStrategies(
        start=[start], stop=stop, config=UserTurnCompletionConfig(instructions=_INSTRUCTIONS),
    ) if llm_judges else UserTurnStrategies(start=[start], stop=stop)
    return {
        "user_turn_strategies": strategies,
        # Added to the STT's own end-of-turn detection, or else to Smart Turn.
        "user_turn_strategies_params": UserTurnStrategiesParams(stop_merge_mode=MergeMode.EXTEND),
    }


def without_marker(text: str) -> str:
    """What the agent really said: its context message without the turn marker."""
    return text.strip().lstrip("".join(_MARKERS)).strip()


def is_waiting(message) -> bool:
    """An agent message that only says: the user wasn't finished yet."""
    return (isinstance(message, dict) and message.get("role") == "assistant"
            and isinstance(message.get("content"), str) and message["content"].strip() in _WAITING)
