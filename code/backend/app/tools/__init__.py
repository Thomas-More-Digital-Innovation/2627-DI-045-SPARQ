"""Actions the assistant can take.

Each tool is an async function; Pipecat derives what the LLM sees from its
signature and docstring. Add a module here and list the function in TOOLS.
"""

from app.tools.clock import get_current_time

TOOLS = [get_current_time]
