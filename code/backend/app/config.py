"""Languages and the rules every agent gets. The AI services are connectors, set up by
admins in the app (app/connectors.py, app/providers.py)."""

from pipecat.transcriptions.language import Language

# Added to every agent's system prompt: the reply is spoken, and tools are real.
# (There is no default prompt: users always talk to an agent, with the prompt they wrote.)
VOICE_RULES = (
    "Your replies are spoken aloud: keep them short and conversational, and do not "
    "use markdown, lists or emoji. Use the available tools when they help, and never "
    "claim to have done something that no tool has done."
)


# The languages a user can pick in the app; the first is the default. The name is how
# the LLM is told what to speak (a name, not a code it might read out).
# To add a language: add it here and to PIPER_VOICES (other TTS connectors: set its voice
# in Manage > AI connectors), and add its texts to the frontend (src/i18n.ts).
LANGUAGES = {"en": "English", "nl": "Dutch"}
DEFAULT_LANGUAGE = next(iter(LANGUAGES))
# Keep in sync with VOICES of the tts service in docker-compose.ai.yml.
PIPER_VOICES = {"en": "en_US-lessac-medium", "nl": "nl_NL-pim-medium"}


def language_name(code: str) -> str:
    return LANGUAGES[code]


# A typo in LANGUAGES fails at startup, not in a session.
for _code in LANGUAGES:
    Language(_code)
