from datetime import datetime

from pipecat.services.llm_service import FunctionCallParams


async def get_current_time(params: FunctionCallParams, **_ignored):
    """Get the current local date and time of the server."""
    # **_ignored: small local models sometimes invent arguments; they must not break the call.
    now = datetime.now().astimezone()
    await params.result_callback({"now": now.isoformat(), "weekday": now.strftime("%A")})
