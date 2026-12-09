"""ICS calendar: each user gives the secret ICS link of their own calendar (Google, Outlook,
iCloud, ...). Read only: the agent looks up appointments."""

import asyncio
from datetime import date, datetime, time, timedelta

import icalendar
import recurring_ical_events

from app.integrations import Integration, Tool, fetch_public

MAX_EVENTS, MAX_DAYS = 50, 366
# Occurrences looked at, at most: a calendar may repeat something every second, which would be
# millions in a year (minutes of CPU, gigabytes of memory for everyone on this server).
MAX_SCAN = 5000


def _day(value, default: date) -> date:
    try:
        return date.fromisoformat(str(value)) if value else default
    except ValueError:
        return default


def _when(value) -> str:
    if isinstance(value, datetime):
        return (value.astimezone() if value.tzinfo else value).strftime("%Y-%m-%d %H:%M")
    return value.isoformat() if isinstance(value, date) else ""


def _start_day(event) -> date | None:
    value = event.get("DTSTART").dt if event.get("DTSTART") else None
    return value.date() if isinstance(value, datetime) else value


def _events(data: bytes, start: date, end: date, query: str) -> list[dict]:
    """In order of start time, one at a time (after(), not between(), which makes them all first):
    stops at the end date, at MAX_EVENTS found, or at MAX_SCAN looked at."""
    calendar = icalendar.Calendar.from_ical(data)
    rows = []
    # From 00:00, not the bare date: then something still running at midnight (a night shift) counts too.
    for scanned, event in enumerate(recurring_ical_events.of(calendar).after(datetime.combine(start, time.min))):
        day = _start_day(event)
        if scanned >= MAX_SCAN or len(rows) >= MAX_EVENTS or (day and day > end):
            break
        row = {
            "title": str(event.get("SUMMARY", "")),
            "start": _when(event.get("DTSTART").dt if event.get("DTSTART") else None),
            "end": _when(event.get("DTEND").dt if event.get("DTEND") else None),
            "location": str(event.get("LOCATION", "")) or None,
        }
        text = f"{row['title']} {row['location'] or ''} {event.get('DESCRIPTION', '')}".lower()
        if not query or query.lower() in text:
            rows.append(row)
    return rows


async def list_events(link: str, _key, args: dict):
    today = date.today()
    start = _day(args.get("from_date"), today)
    end = min(_day(args.get("to_date"), start + timedelta(days=7)), start + timedelta(days=MAX_DAYS))
    data = await fetch_public(link)
    events = await asyncio.to_thread(_events, data, start, end, str(args.get("query") or ""))
    return {"from": start.isoformat(), "to": end.isoformat(), "events": events}


INTEGRATION = Integration(
    label="ICS calendar",
    can_write=False,
    token_is_url=True,
    category="planning",
    icon="calendar",
    texts={
        "en": {
            "name": "ICS calendar",
            "description": "Appointments from Google, Outlook or iCloud calendars, via a secret ICS link. Read only.",
            "how_to": "Paste the secret iCal address of your calendar. Google Calendar: Settings, your calendar, "
                      "Secret address in iCal format. Outlook: Settings, Calendar, Shared calendars, Publish a "
                      "calendar (ICS).",
            "placeholder": "https://…/basic.ics",
        },
        "nl": {
            "name": "ICS-agenda",
            "description": "Afspraken uit Google-, Outlook- of iCloud-agenda's, via een geheime ICS-link. Alleen lezen.",
            "how_to": "Plak het geheime iCal-adres van je agenda. Google Agenda: Instellingen, je agenda, Geheim "
                      "adres in iCal-indeling. Outlook: Instellingen, Agenda, Gedeelde agenda's, Een agenda "
                      "publiceren (ICS).",
        },
    },
    tools=[Tool(
        name="list_events",
        description="Appointments in the user's calendar between two dates (default: today and the coming "
                    "7 days), optionally only those matching a search text. Work out the dates from today's "
                    "date, e.g. 'this month' is from today to the last day of this month.",
        properties={
            "from_date": {"type": "string", "description": "First day, YYYY-MM-DD. Default: today."},
            "to_date": {"type": "string", "description": "Last day, YYYY-MM-DD. Default: 7 days after from_date."},
            "query": {"type": "string", "description": "Only appointments containing this text."},
        },
        required=[],
        read_only=True,
        run=list_events,
    )],
)
