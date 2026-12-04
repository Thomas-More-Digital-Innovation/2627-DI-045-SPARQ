from datetime import datetime

from pipecat.services.llm_service import FunctionCallParams


async def get_current_time(params: FunctionCallParams):
    """Get the current local date and time of the server."""
    now = datetime.now().astimezone()
    await params.result_callback({"now": now.isoformat(), "weekday": now.strftime("%A")})
