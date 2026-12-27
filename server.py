#!/usr/bin/env python3
"""Local Florida Signal preview + public-data integration service.

The public data itself is read in-browser from Supabase under RLS. This server
adds same-origin meeting/storm feeds, durable local email capture, an optional
server-side Mailchimp upsert, and an approved-only Florida Desk/CMS adapter.
"""

from __future__ import annotations

import base64
from health_snapshot import HealthSnapshot, collect_reads
import argparse
import hmac
import json
import hashlib
import os
import re
import sqlite3
import stat
import threading
import time
import urllib.error
import urllib.request
from datetime import date, datetime, time as clock_time, timedelta, timezone
from html import unescape
from html.parser import HTMLParser
from http import HTTPStatus
from http.client import HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, urlencode, urljoin, urlparse
from zoneinfo import ZoneInfo


ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
DB_PATH = Path(os.getenv("FLORIDA_SIGNAL_DB_PATH", str(DATA_DIR / "florida_signal_cms.sqlite"))).expanduser()
AGENDA_RECON_PATH = DATA_DIR / "agenda_recon.json"
SITE_MODE_PATH = DATA_DIR / "site_mode.json"
NHC_URL = "https://www.nhc.noaa.gov/CurrentStorms.json"
LEGISTAR_CALENDAR_URL = "https://fortlauderdale.legistar.com/Calendar.aspx"
FLTV_URL = "https://www.fortlauderdale.gov/government/departments-i-z/strategic-communications/fltv"
DRC_AGENDA_URL = "https://www.fortlauderdale.gov/Government/Departments/City-Clerks-Office/Advisory-Boards-Committees-and-Authorities-Agendas-and-Minutes/Development-Review-Committee"
DRC_DETAILS_URL = "https://www.fortlauderdale.gov/Government/Departments/Development-Services/Urban-Design-and-Planning/Development-Applications-Boards-and-Committees/Development-Review-Committee"
EDITORIAL_MEETING_CHECKED_AT = "2026-07-17T02:15:00-04:00"
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
ZIP_RE = re.compile(r"^\d{5}(?:-\d{4})?$")
MAX_BODY = 4096
RATE_WINDOW_SECONDS = 60
RATE_LIMIT = 6
SUBSCRIBE_RATE_WINDOW_SECONDS = 60 * 60
SUBSCRIBE_RATE_LIMIT = 3
PUBLIC_ORIGINS = {
    origin.strip().rstrip("/")
    for origin in os.getenv(
        "FLORIDA_SIGNAL_PUBLIC_ORIGINS",
        "https://thefloridasignal.com,https://www.thefloridasignal.com",
    ).split(",")
    if origin.strip()
}
_rate_lock = threading.Lock()
_rate_hits: dict[str, list[float]] = {}
_subscribe_rate_hits: dict[str, list[float]] = {}
_nhc_lock = threading.Lock()
_nhc_cache: dict[str, Any] = {"at": 0.0, "payload": None}
_meeting_lock = threading.Lock()
_meeting_cache: dict[str, Any] = {"at": 0.0, "payload": None}
_cms_lock = threading.Lock()
_cms_cache: dict[str, Any] = {"at": 0.0, "payload": None}

CMS_BASE_URL = os.getenv("FLORIDA_SIGNAL_CMS_URL", "").strip().rstrip("/")
CMS_TOKEN = os.getenv("FLORIDA_SIGNAL_CMS_TOKEN", "").strip()
CMS_MARKET = re.sub(r"[^a-z0-9-]", "", os.getenv("FLORIDA_SIGNAL_CMS_MARKET", "broward").strip().lower()) or "broward"
CMS_CITY = re.sub(r"[^a-z0-9-]", "", os.getenv("FLORIDA_SIGNAL_CMS_CITY", "fort-lauderdale").strip().lower()) or "fort-lauderdale"
STORM_MODE_OVERRIDE = os.getenv("FLORIDA_SIGNAL_STORM_MODE", "").strip().lower()
MAILCHIMP_API_KEY = os.getenv("MAILCHIMP_API_KEY", "").strip()
MAILCHIMP_SERVER_PREFIX = os.getenv("MAILCHIMP_SERVER_PREFIX", "us2").strip()
MAILCHIMP_AUDIENCE_ID = os.getenv("MAILCHIMP_AUDIENCE_ID", "123540d751").strip()
MAILCHIMP_ZIP_MERGE_TAG = os.getenv("MAILCHIMP_ZIP_MERGE_TAG", "WATCHZIP").strip()
MAILCHIMP_CITIES_MERGE_TAG = os.getenv("MAILCHIMP_CITIES_MERGE_TAG", "").strip()
MAILCHIMP_INTERESTS_MERGE_TAG = os.getenv("MAILCHIMP_INTERESTS_MERGE_TAG", "").strip()
MAILCHIMP_UTM_CAMPAIGN_TAG = os.getenv("MAILCHIMP_UTM_CAMPAIGN_TAG", "UTMCAMP").strip()
MAILCHIMP_UTM_SOURCE_TAG = os.getenv("MAILCHIMP_UTM_SOURCE_TAG", "UTMSRCE").strip()
MAILCHIMP_UTM_MEDIUM_TAG = os.getenv("MAILCHIMP_UTM_MEDIUM_TAG", "UTMMED").strip()
UTM_VALUE_RE = re.compile(r"[^a-zA-Z0-9._-]")
SUPABASE_URL = (os.getenv("FLORIDA_SIGNAL_SUPABASE_URL", "").strip() or "https://jrjewmzkyluxdywyusrw.supabase.co").rstrip("/")
SUPABASE_PUBLISHABLE_KEY = os.getenv("FLORIDA_SIGNAL_SUPABASE_PUBLISHABLE_KEY", "").strip() or "sb_publishable_dEyBjKE_vcTj3YYx4p6XvA_xnkVW3Wb"
PDMR_HEALTH_LATEST_PATH = Path(os.getenv(
    "FLORIDA_SIGNAL_PDMR_HEALTH_LATEST_PATH",
    "/srv/grahamandgold/florida-signal/staging/data/pdmr/health-latest.json",
)).expanduser()
PDMR_HEALTH_RECEIPT_DIR = Path(os.getenv(
    "FLORIDA_SIGNAL_PDMR_HEALTH_RECEIPT_DIR",
    "/srv/grahamandgold/florida-signal/staging/data/pdmr/health-receipts",
)).expanduser()
PDMR_COLLECTOR_RECEIPT_DIR = Path(os.getenv(
    "FLORIDA_SIGNAL_PDMR_COLLECTOR_RECEIPT_DIR",
    "/srv/grahamandgold/florida-signal/staging/data/pdmr/receipts",
)).expanduser()
_health_cache: dict[str, Any] = {"at": 0.0, "payload": None}
_health_snapshot = HealthSnapshot(_health_cache)

ACTIVE_CITY = "fort-lauderdale"
BROWARD_CITIES = {
    "coconut-creek", "cooper-city", "coral-springs", "dania-beach", "davie", "deerfield-beach",
    "fort-lauderdale", "hallandale-beach", "hillsboro-beach", "hollywood", "lauderdale-by-the-sea",
    "lauderdale-lakes", "lauderhill", "lazy-lake", "lighthouse-point", "margate", "miramar",
    "north-lauderdale", "oakland-park", "parkland", "pembroke-park", "pembroke-pines", "plantation",
    "pompano-beach", "sea-ranch-lakes", "southwest-ranches", "sunrise", "tamarac", "west-park", "weston",
    "wilton-manors",
}
BRIEF_INTERESTS = {"development", "neighborhoods", "meetings", "property", "liens", "storm"}
LEGACY_PUBLIC_ROUTES = {
    "/stories.html": "/fort-lauderdale/briefs/",
    "/neighborhoods.html": "/fort-lauderdale/neighborhoods/",
    "/broward.html": "/fort-lauderdale/broward-record/",
    "/graphics.html": "/fort-lauderdale/graphics/",
    "/storm.html": "/fort-lauderdale/storm/",
    "/meetings.html": "/fort-lauderdale/meetings/",
    "/method.html": "/fort-lauderdale/method/",
    "/brand-kit.html": "/fort-lauderdale/brand/",
}


class LegistarCalendarParser(HTMLParser):
    """Extract the public rows Legistar renders before its API exposes them."""

    def __init__(self) -> None:
        super().__init__()
        self.rows: list[list[dict[str, Any]]] = []
        self.in_row = False
        self.in_cell = False
        self.row: list[dict[str, Any]] = []
        self.text: list[str] = []
        self.links: dict[str, str] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if tag == "tr" and ("rgRow" in attributes.get("class", "") or "rgAltRow" in attributes.get("class", "")):
            self.in_row = True
            self.row = []
        elif self.in_row and tag == "td":
            self.in_cell = True
            self.text = []
            self.links = {}
        elif self.in_cell and tag == "a" and attributes.get("href"):
            element_id = attributes.get("id", "")
            href = urljoin(LEGISTAR_CALENDAR_URL, unescape(attributes["href"] or ""))
            if "hypMeetingDetail" in element_id:
                self.links["details"] = href
            elif "hypAgenda" in element_id:
                self.links["agenda"] = href
            elif "hypVideo" in element_id:
                self.links["video"] = href
            elif "hypiCal" in element_id:
                self.links["ical"] = href
        elif self.in_cell and tag == "br":
            self.text.append(" ")

    def handle_data(self, data: str) -> None:
        if self.in_cell:
            self.text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "td" and self.in_cell:
            value = re.sub(r"\s+", " ", unescape("".join(self.text))).strip()
            self.row.append({"text": value, "links": self.links.copy()})
            self.in_cell = False
        elif tag == "tr" and self.in_row:
            if self.row:
                self.rows.append(self.row)
            self.in_row = False


DRC_DATES_2026 = ("2026-07-28", "2026-08-11", "2026-08-25", "2026-09-08", "2026-09-22", "2026-10-13", "2026-10-27", "2026-11-10", "2026-11-24", "2026-12-08")
INDUSTRY_EVENTS_2026 = (
    {
        "title": "Tower Club Real Estate Luncheon · South Florida Advantage",
        "date": "2026-07-22",
        "time": "3:30 PM",
        "location": "Tower Club Fort Lauderdale · 100 SE 3rd Ave",
        "url": "https://calendar.rworld.com/events/meeting/9cb7b07a-71b5-4b22-bc26-e3876e115068",
        "source": "RWorld official calendar",
        "market": "broward",
        "county": "broward-county",
        "city": "fort-lauderdale",
        "lat": 26.1216385,
        "lon": -80.1397718,
        "coordinate_source": "OpenStreetMap address match · 100 SE 3rd Ave",
    },
    {
        "title": "Meet the General Contractors 2026 · Palm Beach",
        "date": "2026-07-23",
        "time": "4:00 PM",
        "location": "Kravis Center · West Palm Beach",
        "url": "https://www.casf.org/events/2026/07/23/networking/meet-the-general-contractors-2026-palm-beach/",
        "source": "Construction Association of South Florida",
        "market": "palm-beaches",
        "county": "palm-beach-county",
        "city": "west-palm-beach",
    },
    {
        "title": "Networking Breakfast · Suffolk upcoming projects",
        "date": "2026-08-05",
        "time": "7:30 AM",
        "location": "Wyndham Boca Raton · 1950 Glades Road",
        "url": "https://www.casf.org/events/2026/08/05/networking/networking-breakfast-suffolk/",
        "source": "Construction Association of South Florida",
        "market": "palm-beaches",
        "county": "palm-beach-county",
        "city": "boca-raton",
    },
    {
        "title": "Networking Breakfast · Rycon upcoming projects",
        "date": "2026-08-26",
        "time": "7:30 AM",
        "location": "Courtyard by Marriott · 2440 W Cypress Creek Road · Fort Lauderdale",
        "url": "https://www.casf.org/events/2026/08/26/networking/networking-breakfast-rycon-construction/",
        "source": "Construction Association of South Florida",
        "market": "broward",
        "county": "broward-county",
        "city": "fort-lauderdale",
        "lat": 26.2017165,
        "lon": -80.1799911,
        "coordinate_source": "OpenStreetMap address match · 2440 W Cypress Creek Road",
    },
)


def published_room_coordinates(location: str) -> dict[str, Any]:
    """Coordinates only for exact published addresses already checked against OSM."""
    value = location.lower()
    if "1300 west broward boulevard" in value:
        return {"lat": 26.1212783, "lon": -80.1585452, "coordinate_source": "OpenStreetMap address match · 1300 W Broward Blvd"}
    if "700 nw 19" in value or "700 northwest 19" in value:
        return {"lat": 26.1322010, "lon": -80.1670950, "coordinate_source": "OpenStreetMap address match · 700 NW 19 Ave"}
    return {}


CANCELLED_MEETING = re.compile(r"\b(?:cancelled|canceled|postponed)\b", re.I)
WATCHED_MEETING_BODIES = ("commission", "planning and zoning", "redevelopment", "historic preservation")


def official_meeting_details(value, event_id=None):
    if not isinstance(value, str):
        return False
    url = urlparse(value)
    if url.scheme != "https" or url.netloc.lower() != "fortlauderdale.legistar.com" or url.path.lower() != "/meetingdetail.aspx":
        return False
    ids = [v for key, values in parse_qs(url.query, keep_blank_values=True).items()
           if key.lower() in ("legid", "id") for v in values]
    return (len(ids) == 1 and re.fullmatch(r"[1-9][0-9]*", ids[0]) is not None
            and (event_id is None or ids[0] == str(event_id)))


def official_agenda(value):
    if not isinstance(value, str):
        return None
    url = urlparse(value)
    if url.scheme == "https" and url.netloc.lower() in ("fortlauderdale.legistar.com", "legistar.granicus.com"):
        return value
    return None


def calendar_response(request, timeout):
    with urllib.request.urlopen(request, timeout=timeout) as response:
        if response.status != HTTPStatus.OK or response.geturl() != request.full_url:
            raise ValueError("Expected a complete response from the official calendar")
        expected_length = response.headers.get("Content-Length")
        raw = response.read(1000001)
    if len(raw) > 1000000:
        raise ValueError("Official calendar response exceeds size limit")
    if expected_length is not None and len(raw) != int(expected_length):
        raise ValueError("Incomplete official calendar response")
    return raw


def public_meeting(event):
    """The city's data service also returns practice and unpublished records.

    A record marked TEST is never public. A Hidden record is public only when the city
    has posted an agenda or minutes for it. The date is left exactly as the city lists it.
    """
    comment = event.get("EventComment")
    if isinstance(comment, str) and comment.strip().casefold() == "test":
        return False
    status = event.get("EventAgendaStatusName")
    hidden = isinstance(status, str) and status.strip().casefold() == "hidden"
    return not hidden or any(official_agenda(event.get(name)) for name in ("EventAgendaFile", "EventMinutesFile"))


def official_api_meetings(now_et):
    first = now_et.date()
    last = first + timedelta(days=30)
    query = urlencode({"$filter": f"EventDate ge datetime'{first}T00:00:00' and EventDate le datetime'{last}T23:59:59'",
                       "$orderby": "EventDate asc", "$top": 100})
    request = urllib.request.Request("https://webapi.legistar.com/v1/fortlauderdale/events?" + query,
        headers={"Accept": "application/json", "User-Agent": "Florida Signal calendar check"})
    events = json.loads(calendar_response(request, timeout=4))
    if not isinstance(events, list) or len(events) >= 100:
        raise ValueError("Incomplete official calendar window")
    meetings = []
    seen = set()
    for event in events:
        if not isinstance(event, dict) or not isinstance(event.get("EventBodyName"), str):
            raise ValueError("Missing official meeting body")
        title = event["EventBodyName"].strip()
        if not title:
            raise ValueError("Missing official meeting title")
        if not any(body in title.lower().replace("&", "and") for body in WATCHED_MEETING_BODIES) or not public_meeting(event):
            continue
        identifier = event.get("EventId")
        details = event.get("EventInSiteURL")
        if type(identifier) is not int or identifier <= 0 or identifier in seen or not official_meeting_details(details, identifier):
            raise ValueError("Unverified official meeting identity")
        seen.add(identifier)
        event_date = datetime.fromisoformat(event.get("EventDate") or "").date()
        if not first <= event_date <= last:
            raise ValueError("Meeting outside requested date window")
        flags = [title, event.get("EventAgendaStatusName"), event.get("EventComment"), event.get("EventTime"),
                 event.get("EventLocation"), event.get("EventMinutesStatusName")]
        if any(CANCELLED_MEETING.search(value) for value in flags if isinstance(value, str)):
            continue
        clock = (event.get("EventTime") or "").strip()
        starts = None
        if clock and clock.upper() not in ("TBA", "TBD"):
            starts = datetime.combine(event_date, datetime.strptime(clock, "%I:%M %p").time(), tzinfo=now_et.tzinfo)
            if now_et > starts + timedelta(hours=4):
                continue
        location = event.get("EventLocation") or ""
        agenda = official_agenda(event.get("EventAgendaFile"))
        meetings.append({"title": title, "date": event_date.isoformat(), "time": clock if starts else "",
                         "time_precision": "minute" if starts else "date", "location": location,
                         "details_url": details, "agenda_url": agenda or details, "agenda_available": bool(agenda),
                         "watch_url": FLTV_URL if "commission" in title.lower() else None, "ical_url": None,
                         "source": "Fort Lauderdale Legistar", "market": "broward", "county": "broward-county",
                         "city": "fort-lauderdale", "category": "government",
                         "status": "in session window" if starts and starts <= now_et else "scheduled",
                         "starts_at": starts.isoformat() if starts else None, "link_label": "Agenda" if agenda else "Official calendar",
                         **published_room_coordinates(location)})
    return meetings


def official_html_meetings(now_et):
    today = now_et.date()
    meetings = []
    request = urllib.request.Request(
        LEGISTAR_CALENDAR_URL,
        headers={"User-Agent": "FloridaSignalPreview/1.0 (public-meeting watch)"},
    )
    parser = LegistarCalendarParser()
    parser.feed(calendar_response(request, timeout=2).decode("utf-8", errors="replace"))
    for cells in parser.rows:
        if len(cells) < 7:
            continue
        title = cells[0]["text"]
        if CANCELLED_MEETING.search(" ".join(cell["text"] for cell in cells)) or not any(body in title.lower() for body in WATCHED_MEETING_BODIES):
            continue
        try:
            event_date = datetime.strptime(cells[1]["text"], "%m/%d/%Y").date()
        except ValueError:
            continue
        if event_date < today:
            continue
        try:
            start_clock = datetime.strptime(cells[3]["text"], "%I:%M %p").time()
        except ValueError:
            start_clock = None
        starts_at = datetime.combine(event_date, start_clock, tzinfo=now_et.tzinfo) if start_clock else None
        session_hours = 5 if "development review" in title.lower() else 4
        if starts_at and now_et > starts_at + timedelta(hours=session_hours):
            continue
        lifecycle = "in session window" if starts_at and starts_at <= now_et else "scheduled"
        details_url = cells[5]["links"].get("details")
        if not official_meeting_details(details_url):
            continue
        agenda_url = official_agenda(cells[6]["links"].get("agenda"))
        video_url = official_agenda(cells[10]["links"].get("video")) if len(cells) > 10 else None
        if not video_url and ("commission" in title.lower() or "workshop" in title.lower()):
            video_url = FLTV_URL
        meetings.append(
            {
                "title": title,
                "date": event_date.isoformat(),
                "time": cells[3]["text"],
                "location": cells[4]["text"],
                "details_url": details_url,
                "agenda_url": agenda_url or details_url,
                "agenda_available": bool(agenda_url),
                "watch_url": video_url,
                "ical_url": official_agenda(cells[2]["links"].get("ical")),
                "source": "Fort Lauderdale Legistar",
                "market": "broward",
                "county": "broward-county",
                "city": "fort-lauderdale",
                "status": lifecycle,
                "starts_at": starts_at.isoformat() if starts_at else None,
                "time_precision": "minute" if starts_at else "date",
                "category": "government",
                "link_label": "Agenda" if agenda_url else "Official calendar",
                **published_room_coordinates(cells[4]["text"]),
            }
        )
    return meetings


def meeting_payload() -> dict[str, Any]:
    now = time.time()
    with _meeting_lock:
        if _meeting_cache["payload"] is not None and now - float(_meeting_cache["at"]) < 900:
            return _meeting_cache["payload"]
        now_et = datetime.now(ZoneInfo("America/New_York"))
        today = now_et.date()
        meetings: list[dict[str, Any]] = []
        partial = False
        official_complete = False
        try:
            meetings = official_api_meetings(now_et)
            official_complete = True
        except (HTTPException, OSError, ValueError, TypeError, AttributeError):
            try:
                meetings = official_html_meetings(now_et)
            except (HTTPException, OSError, ValueError, TypeError):
                meetings = []
            partial = True

        official_watched_count = len(meetings) if official_complete else None
        for date_text in DRC_DATES_2026:
            event_date = datetime.strptime(date_text, "%Y-%m-%d").date()
            if event_date < today:
                continue
            starts_at = datetime.combine(event_date, clock_time(9, 0), tzinfo=ZoneInfo("America/New_York"))
            if now_et > starts_at + timedelta(hours=5):
                continue
            meetings.append(
                {
                    "title": "Development Review Committee",
                    "date": date_text,
                    "time": "9:00 AM",
                    "location": "Development Services · 700 NW 19 Ave",
                    "details_url": DRC_DETAILS_URL,
                    "agenda_url": DRC_AGENDA_URL,
                    "agenda_available": False,
                    "watch_url": None,
                    "ical_url": None,
                    "source": "City published 2026 DRC schedule",
                    "market": "broward",
                    "county": "broward-county",
                    "city": "fort-lauderdale",
                    "status": "in session window" if starts_at <= now_et else "scheduled",
                    "starts_at": starts_at.isoformat(),
                    "category": "government",
                    "link_label": "Agenda source",
                    "lat": 26.1322010,
                    "lon": -80.1670950,
                    "coordinate_source": "OpenStreetMap address match · 700 NW 19 Ave",
                    "verified_at": EDITORIAL_MEETING_CHECKED_AT,
                    "refresh_mode": "source-cited editorial schedule",
                }
            )

        for industry_event in INDUSTRY_EVENTS_2026:
            event_date = datetime.strptime(industry_event["date"], "%Y-%m-%d").date()
            start_clock = datetime.strptime(industry_event["time"], "%I:%M %p").time()
            starts_at = datetime.combine(event_date, start_clock, tzinfo=ZoneInfo("America/New_York"))
            if now_et > starts_at + timedelta(hours=4):
                continue
            meetings.append(
                {
                    "title": industry_event["title"],
                    "date": industry_event["date"],
                    "time": industry_event["time"],
                    "location": industry_event["location"],
                    "details_url": industry_event["url"],
                    "agenda_url": industry_event["url"],
                    "agenda_available": False,
                    "watch_url": None,
                    "ical_url": None,
                    "source": industry_event["source"],
                    "market": industry_event["market"],
                    "county": industry_event["county"],
                    "city": industry_event["city"],
                    "status": "in session window" if starts_at <= now_et else "scheduled",
                    "starts_at": starts_at.isoformat(),
                    "category": "industry",
                    "link_label": "Event details",
                    "verified_at": EDITORIAL_MEETING_CHECKED_AT,
                    "refresh_mode": "source-cited editorial listing",
                    **({"lat": industry_event["lat"], "lon": industry_event["lon"], "coordinate_source": industry_event["coordinate_source"]} if "lat" in industry_event else {}),
                }
            )

        def sort_key(meeting: dict[str, Any]) -> tuple[str, str]:
            try:
                normalized_time = datetime.strptime(meeting["time"], "%I:%M %p").strftime("%H:%M")
            except ValueError:
                normalized_time = "23:59"
            return meeting["date"], normalized_time

        meetings.sort(key=sort_key)
        verified_at = datetime.now(timezone.utc).isoformat()
        for meeting in meetings:
            fingerprint = "|".join(
                [meeting["title"], meeting["date"], meeting.get("time", ""), meeting.get("agenda_url", ""), meeting["source"]]
            )
            meeting["source_hash"] = hashlib.sha256(fingerprint.encode("utf-8")).hexdigest()[:16]
            meeting.setdefault("verified_at", verified_at)
            meeting.setdefault("refresh_mode", "15-minute official-calendar check")
        payload = {
            # The verified API window is already bounded. Truncating its rows here
            # can hide a city meeting behind separate editorial listings.
            "meetings": meetings if official_complete else meetings[:20],
            "calendar_url": LEGISTAR_CALENDAR_URL,
            "updated_at": verified_at,
            "cache_seconds": 900,
            "partial": partial,
            "official_calendar_complete": official_complete,
            "official_watched_count": official_watched_count,
        }
        _meeting_cache.update({"at": now, "payload": payload})
        return payload


def is_public_http_url(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    parsed = urlparse(value)
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def supabase_public_rows(path: str) -> list[dict[str, Any]]:
    url = f"{SUPABASE_URL}/rest/v1/{path}"
    for attempt in range(2):
        request = urllib.request.Request(
            url,
            headers={"Accept": "application/json", "apikey": SUPABASE_PUBLISHABLE_KEY, "User-Agent": "FloridaSignalDataHealth/1.0"},
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                payload = json.loads(response.read(2_000_000).decode("utf-8"))
            break
        except urllib.error.HTTPError as error:
            if attempt or error.code not in {500, 502, 503, 504}:
                raise
            time.sleep(0.15)
    if not isinstance(payload, list):
        raise ValueError("Supabase health response must be a list")
    return [row for row in payload if isinstance(row, dict)]


def parse_source_time(value: Any) -> datetime | None:
    if not value:
        return None
    text = str(value).strip().replace("Z", "+00:00")
    # PostgreSQL may omit trailing microsecond zeroes (for example `.61819+00:00`). Some Python
    # runtimes reject that otherwise valid timestamp, and the old date-only fallback then made a
    # minutes-old feed look almost a day stale. Normalize fractions to six digits first.
    fractional = re.match(r"^(?P<prefix>.*\.)(?P<digits>\d+)(?P<offset>[+-]\d{2}:\d{2})$", text)
    if fractional:
        digits = fractional.group("digits")[:6].ljust(6, "0")
        text = fractional.group("prefix") + digits + fractional.group("offset")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        try:
            parsed = datetime.strptime(text[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def health_status(
    value: Any,
    current_hours: float,
    delayed_hours: float,
    *,
    now: datetime | None = None,
) -> str:
    parsed = parse_source_time(value)
    if not parsed:
        return "unavailable"
    observed = now or datetime.now(timezone.utc)
    if observed.tzinfo is None:
        observed = observed.replace(tzinfo=timezone.utc)
    age = max(0.0, (observed.astimezone(timezone.utc) - parsed).total_seconds() / 3600)
    if age <= current_hours:
        return "current"
    if age <= delayed_hours:
        return "delayed"
    return "stale"


def business_calendar_age(
    value: Any,
    *,
    now: datetime | None = None,
    holidays: set[date] | None = None,
    release_hour: int = 12,
) -> int | None:
    """Count completed Florida weekdays after an event; holidays are caller-supplied."""
    if not value:
        return None
    try:
        event_day = datetime.strptime(str(value).strip()[:10], "%Y-%m-%d").date()
    except ValueError:
        return None
    observed = now or datetime.now(timezone.utc)
    if observed.tzinfo is None:
        observed = observed.replace(tzinfo=timezone.utc)
    local = observed.astimezone(ZoneInfo("America/New_York"))
    completed_through = local.date()
    if local.hour < release_hour:
        completed_through -= timedelta(days=1)
    if completed_through <= event_day:
        return 0
    closed = holidays or set()
    age = 0
    cursor = event_day + timedelta(days=1)
    while cursor <= completed_through:
        if cursor.weekday() < 5 and cursor not in closed:
            age += 1
        cursor += timedelta(days=1)
    return age


def verified_clerk_status(event_time: Any, system_time: Any) -> str:
    """Separate a healthy delayed source release from a failed collector."""
    system_status = health_status(system_time, 30, 54)
    event_status = health_status(event_time, 48, 240)
    if "unavailable" in {system_status, event_status}:
        return "unavailable"
    if "stale" in {system_status, event_status}:
        return "stale"
    if "delayed" in {system_status, event_status}:
        return "delayed"
    return "current"


def source_clock_row(
    *,
    source_id: str,
    label: str,
    status: str,
    event_through: Any = None,
    fetched_at: Any = None,
    health_receipt_at: Any = None,
    health_receipt_status: Any = None,
    status_basis: str,
    cadence: str,
    detail: str,
    **extra: Any,
) -> dict[str, Any]:
    """Keep source, observation and terminal-run clocks visibly distinct."""
    return {
        "id": source_id,
        "label": label,
        "status": status,
        "event_through": event_through,
        "fetched_at": fetched_at,
        "health_receipt_at": health_receipt_at,
        "health_receipt_status": health_receipt_status,
        "status_basis": status_basis,
        # Compatibility for older Desk builds. Prefer a terminal receipt when one
        # exists; otherwise expose the row/snapshot observation clock.
        "system_time": health_receipt_at or fetched_at,
        "cadence": cadence,
        "detail": detail,
        **extra,
    }


def _regular_json(path: Path, *, max_bytes: int = 2_000_000) -> tuple[dict[str, Any], bytes]:
    """Open a small regular JSON file without following its final symlink."""
    flags = os.O_RDONLY | getattr(os, "O_CLOEXEC", 0) | getattr(os, "O_NOFOLLOW", 0)
    descriptor = os.open(path, flags)
    handle = os.fdopen(descriptor, "rb")
    try:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode):
            raise ValueError("receipt artifact must be a regular file")
        if info.st_size > max_bytes:
            raise ValueError("receipt artifact exceeds the public health size cap")
        raw = handle.read(max_bytes + 1)
    finally:
        handle.close()
    if len(raw) > max_bytes:
        raise ValueError("receipt artifact exceeds the public health size cap")
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError("receipt artifact must be a JSON object")
    return value, raw


def _nonnegative_receipt_int(value: Any, field: str) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError) as error:
        raise ValueError(f"PDMR receipt field is not an integer: {field}") from error
    if parsed < 0:
        raise ValueError(f"PDMR receipt field is negative: {field}")
    return parsed


def _bound_receipt(
    pointer: dict[str, Any],
    *,
    receipt_dir: Path,
    pointer_schema: str,
    receipt_schema: str,
    receipt_kind: str,
) -> tuple[dict[str, Any], str, str]:
    """Follow one SHA-bound pointer inside its configured private directory."""
    if pointer.get("schema_version") != pointer_schema:
        raise ValueError("unexpected receipt-pointer schema")
    expected_sha = str(pointer.get("receipt_sha256") or "")
    if not re.fullmatch(r"[0-9a-f]{64}", expected_sha):
        raise ValueError("receipt pointer has no valid SHA-256")
    configured_dir = receipt_dir.resolve(strict=True)
    candidate = Path(str(pointer.get("receipt_path") or ""))
    if not candidate.is_absolute() or candidate.is_symlink():
        raise ValueError("receipt pointer path is not an absolute regular-file candidate")
    resolved = candidate.resolve(strict=True)
    if resolved.parent != configured_dir:
        raise ValueError("receipt pointer escaped its configured directory")
    receipt, raw = _regular_json(resolved)
    actual_sha = hashlib.sha256(raw).hexdigest()
    if not hmac.compare_digest(actual_sha, expected_sha):
        raise ValueError("receipt pointer SHA-256 mismatch")
    if receipt.get("schema_version") != receipt_schema:
        raise ValueError("unexpected terminal-receipt schema")
    if receipt.get("receipt_kind") != receipt_kind:
        raise ValueError("unexpected terminal-receipt kind")
    return receipt, resolved.name, actual_sha


def pdmr_health_summary() -> dict[str, Any]:
    """Return only sanitized, hash-verified PDMR health evidence for the Desk."""
    pointer, _ = _regular_json(PDMR_HEALTH_LATEST_PATH)
    report, health_name, health_sha = _bound_receipt(
        pointer,
        receipt_dir=PDMR_HEALTH_RECEIPT_DIR,
        pointer_schema="FloridaSignalPdmrHealthLatestV1",
        receipt_schema="FloridaSignalPdmrHealthReceiptV2",
        receipt_kind="pdmr_health_terminal",
    )
    if pointer.get("status") != report.get("status"):
        raise ValueError("PDMR health pointer status does not match its receipt")
    pointer_alert_count = _nonnegative_receipt_int(pointer.get("alert_count"), "pointer.alert_count")
    report_alert_count = _nonnegative_receipt_int(report.get("alert_count"), "report.alert_count")
    if pointer_alert_count != report_alert_count:
        raise ValueError("PDMR health pointer alert count does not match its receipt")

    collector = report.get("collector") if isinstance(report.get("collector"), dict) else {}
    collector_pointer = (
        collector.get("latest_pointer")
        if isinstance(collector.get("latest_pointer"), dict)
        else {}
    )
    collector_receipt, collector_name, collector_sha = _bound_receipt(
        collector_pointer,
        receipt_dir=PDMR_COLLECTOR_RECEIPT_DIR,
        pointer_schema="FloridaSignalPdmrCollectorLatestPointerV1",
        receipt_schema="FloridaSignalPdmrCollectorReceiptV3",
        receipt_kind="pdmr_collector_terminal",
    )
    if collector_pointer.get("run_id") != collector_receipt.get("run_id"):
        raise ValueError("PDMR collector pointer run does not match its receipt")
    if collector_pointer.get("status") != collector_receipt.get("status"):
        raise ValueError("PDMR collector pointer status does not match its receipt")

    mirror = report.get("mirror") if isinstance(report.get("mirror"), dict) else {}
    parity = mirror.get("parity") if isinstance(mirror.get("parity"), dict) else {}
    parity_tables = parity.get("tables") if isinstance(parity.get("tables"), dict) else {}
    expected_tables = {
        "parcel_events", "parcel_event_versions",
        "pdmr_collection_failures", "pdmr_collection_runs",
    }
    exact_tables = set(parity_tables) == expected_tables
    parity_safe: dict[str, Any] = {}
    for table in sorted(expected_tables):
        proof = parity_tables.get(table) if isinstance(parity_tables.get(table), dict) else {}
        local = proof.get("local") if isinstance(proof.get("local"), dict) else {}
        remote = proof.get("supabase") if isinstance(proof.get("supabase"), dict) else {}
        local_count = _nonnegative_receipt_int(local.get("count"), f"{table}.local.count")
        remote_count = _nonnegative_receipt_int(remote.get("count"), f"{table}.supabase.count")
        local_pk = str(local.get("pk_set_sha256") or "")
        remote_pk = str(remote.get("pk_set_sha256") or "")
        # The health receipt deliberately hashes the sanitized parity
        # projection, excluding local-only fields such as SQLite rowids and
        # observation clocks. Bind to that exact receipt contract; accepting
        # the older generic key silently downgraded valid four-table parity.
        local_rows = str(local.get("sanitized_rowset_sha256") or "")
        remote_rows = str(remote.get("sanitized_rowset_sha256") or "")
        hashes_valid = all(
            re.fullmatch(r"[0-9a-f]{64}", value)
            for value in (local_pk, remote_pk, local_rows, remote_rows)
        )
        parity_safe[table] = {
            "status": (
                "passed"
                if proof.get("status") == "passed"
                and local_count == remote_count and hashes_valid
                and local_pk == remote_pk and local_rows == remote_rows
                else "unverified"
            ),
            "local_count": local_count,
            "supabase_count": remote_count,
            "local_pk_sha256": local_pk,
            "supabase_pk_sha256": remote_pk,
            "local_rowset_sha256": local_rows,
            "supabase_rowset_sha256": remote_rows,
        }
    parity_passed = bool(
        parity.get("status") == "passed"
        and exact_tables
        and all(item["status"] == "passed" for item in parity_safe.values())
    )

    automation = (
        report.get("automation_proof")
        if isinstance(report.get("automation_proof"), dict)
        else {}
    )
    units = automation.get("units") if isinstance(automation.get("units"), dict) else {}
    unit_proof_passed = set(units) == {"collector", "mirror", "health"} and all(
        isinstance(item, dict)
        and item.get("status") == "passed"
        and item.get("timer_enabled") is True
        and item.get("timer_active") is True
        for item in units.values()
    )
    collector_exit_code = _nonnegative_receipt_int(
        collector_receipt.get("exit_code"), "collector.exit_code"
    )
    natural_run_passed = bool(
        automation.get("status") == "passed"
        and automation.get("collector_invocation") == "scheduled_live"
        and automation.get("collector_run_id") == collector_receipt.get("run_id")
        and collector_receipt.get("invocation") == "scheduled_live"
        and collector_receipt.get("status") == "ok"
        and collector_exit_code == 0
        and unit_proof_passed
    )

    local = report.get("local") if isinstance(report.get("local"), dict) else {}
    database_run = (
        collector_receipt.get("database_run")
        if isinstance(collector_receipt.get("database_run"), dict)
        else {}
    )
    counts = collector_receipt.get("counts") if isinstance(collector_receipt.get("counts"), dict) else {}
    records_observed = _nonnegative_receipt_int(database_run.get("records_seen"), "collector.records_observed")
    records_attempted = _nonnegative_receipt_int(counts.get("attempted"), "collector.records_attempted")
    records_rejected = _nonnegative_receipt_int(counts.get("rejected"), "collector.records_rejected")
    collector_errors = _nonnegative_receipt_int(counts.get("errors"), "collector.errors")
    count_parts = {
        key: _nonnegative_receipt_int(counts.get(key), f"collector.{key}")
        for key in ("inserted", "updated", "migrated", "unchanged")
    }
    if records_attempted != sum(count_parts.values()) + records_rejected:
        raise ValueError("PDMR collector attempted accounting does not reconcile")
    records_written = sum(count_parts[key] for key in ("inserted", "updated", "migrated"))
    alerts = report.get("alerts") if isinstance(report.get("alerts"), list) else []
    alert_codes = sorted({
        str(item.get("code")) for item in alerts
        if isinstance(item, dict) and item.get("code")
    })
    healthy = bool(
        report.get("status") == "healthy"
        and report_alert_count == 0
        and not alert_codes
        and parity_passed
    )
    mirror_pointer = mirror.get("latest_pointer") if isinstance(mirror.get("latest_pointer"), dict) else {}
    return {
        "schema_version": "FloridaSignalPublicPdmrHealthV1",
        "status": "verified" if healthy and natural_run_passed else "unverified",
        "health_status": report.get("status") or "unavailable",
        "generated_at": report.get("generated_at"),
        "alert_count": report_alert_count,
        "alert_codes": alert_codes,
        "natural_schedule_proof": "passed" if natural_run_passed else "unverified",
        "local": {
            "events": _nonnegative_receipt_int(local.get("events"), "local.events"),
            "versions": _nonnegative_receipt_int(local.get("versions"), "local.versions"),
            "unresolved_failures": _nonnegative_receipt_int(local.get("unresolved_failures"), "local.unresolved_failures"),
            "abandoned_failures": _nonnegative_receipt_int(local.get("abandoned_failures"), "local.abandoned_failures"),
            "orphan_running_rows": _nonnegative_receipt_int(local.get("orphan_running_rows"), "local.orphan_running_rows"),
        },
        "collector": {
            "run_id": collector_receipt.get("run_id"),
            "started_at": collector_receipt.get("started_at"),
            "finished_at": collector_receipt.get("finished_at"),
            "status": collector_receipt.get("status"),
            "invocation": collector_receipt.get("invocation"),
            "records_observed": records_observed,
            "records_attempted": records_attempted,
            "records_written": records_written,
            "records_rejected": records_rejected,
            "errors": collector_errors,
        },
        "mirror": {
            "status": mirror_pointer.get("status") or mirror.get("latest_terminal_status"),
            "updated_at": mirror_pointer.get("updated_at"),
            "cohort_status": (mirror.get("cohort") or {}).get("status") if isinstance(mirror.get("cohort"), dict) else None,
            "has_more": (mirror.get("cohort") or {}).get("has_more") if isinstance(mirror.get("cohort"), dict) else None,
            "parity_status": "passed" if parity_passed else "unverified",
            "tables": parity_safe,
        },
        "receipt": {
            "health_name": health_name,
            "health_sha256": health_sha,
            "collector_name": collector_name,
            "collector_sha256": collector_sha,
        },
    }


def preliminary_clerk_status(
    event_time: Any,
    run: dict[str, Any],
    *,
    now: datetime | None = None,
) -> str:
    run_status = str(run.get("status") or "").lower()
    run_time = run.get("completed_at") or run.get("observed_at")
    if not run_time:
        return "unavailable"
    if run_status == "failed":
        return "error"
    if run_status not in {"ok", "empty", "source_wait"}:
        return "unavailable"
    run_freshness = health_status(run_time, 2.5, 6, now=now)
    if run_freshness in {"stale", "unavailable"}:
        return run_freshness
    event_business_days = business_calendar_age(event_time, now=now)
    if event_business_days is None:
        return "unavailable"
    if event_business_days > 2:
        return "stale"
    if run_freshness == "delayed" or event_business_days > 0:
        return "delayed"
    return "current"


def editorial_receipt_status(row: dict[str, Any]) -> str:
    status = str(row.get("status") or "unavailable")
    if status not in {"current", "delayed"}:
        return status
    # These deadlines follow the source's existing cadence/manifest. Weekday
    # snapshot freshness has its own business-calendar gate and stays separate.
    bounds = {"sunbiz-exact-resolver": (30, 36), "transfer-permit-v1": (30, 54)}
    if row.get("component") in bounds:
        fresh = health_status(row.get("system_time"), *bounds[row["component"]])
        if fresh != "current":
            return fresh
    return status


def external_source_row(source_id, label, receipt, cadence):
    terminal = str(receipt.get("status") or "").lower()
    clock = receipt.get("completed_at")
    status = health_status(clock, 30, 54) if terminal in {"ok", "empty"} else (
        "error" if terminal in {"failed", "error"} else "unavailable"
    )
    return source_clock_row(
        source_id=source_id, label=label, status=status,
        event_through=receipt.get("event_through"),
        health_receipt_at=clock, health_receipt_status=terminal or None,
        status_basis="sanitized_terminal_collector_receipt" if receipt else "no_terminal_receipt",
        cadence=cadence,
        detail=(f"Terminal run {terminal}: {receipt.get('rows_accepted', 0)} accepted / "
                f"{receipt.get('rows_rejected', 0)} rejected; event date is separate from collector completion"
                if receipt else "No sanitized terminal collector receipt is available"),
    )


def data_health_payload() -> dict[str, Any]:
    return _health_snapshot.get(build_data_health_payload)


def build_data_health_payload() -> dict[str, Any]:
    queries = {
        'sync': '_meta_sync_runs?select=id,completed_at,rows_synced,tables_touched,errors&order=completed_at.desc&limit=1',
        'latest_application': 'permits?select=applied_date,last_seen_at&applied_date=not.is.null&order=applied_date.desc.nullslast&limit=1',
        'latest_seen': 'permits?select=applied_date,last_seen_at&last_seen_at=not.is.null&order=last_seen_at.desc.nullslast&limit=1',
        'latest_enriched': 'permits?select=last_enriched_at,parcel_checked_at&order=last_enriched_at.desc&limit=1',
        'cache_row': 'dashboard_cache?select=payload,updated_at&id=eq.1&limit=1',
        'verified_clerk_run': 'broward_clerk_records_run?select=business_date,pulled_at_utc,parse_status,observed_doc_count&order=business_date.desc&limit=1',
        'verified_clerk_record': 'broward_clerk_records_doc?select=recording_date_iso&recording_date_iso=not.is.null&order=recording_date_iso.desc&limit=1',
        'preliminary_clerk_record': 'broward_clerk_preliminary?select=record_date,fetched_at,preliminary_first_seen_at,verification_status,source&order=record_date.desc,fetched_at.desc&limit=1',
        'preliminary_clerk_fetch': 'broward_clerk_preliminary?select=fetched_at&fetched_at=not.is.null&order=fetched_at.desc&limit=1',
        'preliminary_clerk_run': 'broward_clerk_preliminary_run?select=status,completed_at,observed_at,attempted_through,event_through,rows_observed,rows_new,reason&order=completed_at.desc&limit=1',
        'transfer_freshness': 'broward_property_transfer_freshness?select=*',
        'editorial_health': 'editorial_pipeline_health?select=component,status,event_through,source_through,system_time,detail,metrics&order=component.asc',
        'external_health': 'external_source_desk_health?select=source_id,status,completed_at,event_through,rows_observed,rows_accepted,rows_rejected',
    }
    reads = {name: (lambda path=path: supabase_public_rows(path)) for name, path in queries.items()}
    reads.update(meetings=meeting_payload, pdmr_health=pdmr_health_summary)
    results, errors = collect_reads(reads)
    sync = (results.get('sync') or [{}])[0]
    latest_application = (results.get('latest_application') or [{}])[0]
    latest_seen = (results.get('latest_seen') or [{}])[0]
    latest_enriched = (results.get('latest_enriched') or [{}])[0]
    cache_row = (results.get('cache_row') or [{}])[0]
    verified_clerk_run = (results.get('verified_clerk_run') or [{}])[0]
    verified_clerk_record = (results.get('verified_clerk_record') or [{}])[0]
    preliminary_clerk_record = (results.get('preliminary_clerk_record') or [{}])[0]
    preliminary_clerk_fetch = (results.get('preliminary_clerk_fetch') or [{}])[0]
    preliminary_clerk_run = (results.get('preliminary_clerk_run') or [{}])[0]
    transfer_freshness = (results.get('transfer_freshness') or [{}])[0]
    editorial_health = results.get('editorial_health', [])
    meetings = results.get('meetings') or {}
    pdmr_health = results.get('pdmr_health') or {}
    pdmr_health_error = next((e.split(':', 1)[1] for e in errors if e.startswith('pdmr_health:')), '')
    external_health = {row.get('source_id'): row for row in results.get('external_health', [])}
    sunbiz_receipt = next(
        (row for row in editorial_health if row.get("component") == "sunbiz-exact-resolver"),
        {},
    )
    stats = cache_row.get("payload", {}).get("stats", {}) if isinstance(cache_row.get("payload"), dict) else {}
    verified_event_time = verified_clerk_record.get("recording_date_iso")
    verified_system_time = verified_clerk_run.get("pulled_at_utc")
    verified_doc_count = verified_clerk_run.get("observed_doc_count")
    verified_detail = (
        f"{verified_doc_count} documents in latest authoritative SFTP load · "
        f"parse {verified_clerk_run.get('parse_status', 'unknown')}"
        if verified_doc_count is not None
        else "Authoritative SFTP documents; recording date is separate from collection time"
    )
    preliminary_event_time = max(
        filter(
            None,
            [
                preliminary_clerk_run.get("event_through"),
                preliminary_clerk_record.get("record_date"),
            ],
        ),
        default=None,
    )
    preliminary_fetched_at = preliminary_clerk_fetch.get("fetched_at")
    preliminary_receipt_at = (
        preliminary_clerk_run.get("completed_at")
        or preliminary_clerk_run.get("observed_at")
    )
    preliminary_status_basis = (
        "event_and_terminal_collector_run"
        if preliminary_receipt_at
        else "row_fetch_only_no_terminal_receipt"
    )
    preliminary_detail = (
        "Same-day public-search text; source-event delay and collector-run health are "
        "independent; reconciled against the authoritative SFTP feed and never presented "
        "as verified early"
        if preliminary_receipt_at
        else "Preliminary rows are readable, but no terminal collector receipt answered; "
        "row fetch time is not collector health"
    )
    transfer_snapshot_status = "unavailable"
    if transfer_freshness:
        transfer_snapshot_status = "current" if transfer_freshness.get("snapshot_is_current") else "stale"
    transfer_receipt = next(
        (row for row in editorial_health if row.get("component") == "property-transfer-snapshot"),
        {},
    )
    try:
        sync_errors = int(sync.get("errors", 0)) if sync else 0
    except (TypeError, ValueError):
        sync_errors = 1
    sync_status = health_status(sync.get("completed_at"), 1.25, 3)
    if sync and sync_errors:
        sync_status = "error"
    pdmr_collector = (
        pdmr_health.get("collector")
        if isinstance(pdmr_health.get("collector"), dict)
        else {}
    )
    pdmr_verified = pdmr_health.get("status") == "verified"
    pdmr_status = (
        health_status(pdmr_health.get("generated_at"), 0.5, 2)
        if pdmr_verified
        else "error"
        if pdmr_health and pdmr_health.get("health_status") in {"attention", "error"}
        else "unverified"
        if pdmr_health
        else "unavailable"
    )
    pdmr_detail = (
        f"{pdmr_health.get('local', {}).get('events', 0)} events / "
        f"{pdmr_health.get('local', {}).get('versions', 0)} versions; latest collector "
        f"{pdmr_collector.get('records_attempted')} attempted / "
        f"{pdmr_collector.get('records_written')} written / "
        f"{pdmr_collector.get('records_rejected')} rejected; four-table Supabase parity "
        f"{pdmr_health.get('mirror', {}).get('parity_status', 'unverified')}; natural schedule proof "
        f"{pdmr_health.get('natural_schedule_proof', 'unverified')}"
        if pdmr_health
        else f"No valid hash-bound PDMR health receipt ({pdmr_health_error or 'unavailable'})"
    )
    source_rows = [
        source_clock_row(source_id="supabase-sync", label="Public mirror", status=sync_status, health_receipt_at=sync.get("completed_at"), health_receipt_status=(("failed" if sync_errors else "ok") if sync else None), status_basis="terminal_sync_run", cadence="every 30 minutes", detail=f"{sync.get('rows_synced', 0)} rows in latest run · {sync.get('errors', 0)} errors" if sync else "No sync run visible"),
        source_clock_row(source_id="permits", label="Permit applications", status=health_status(latest_seen.get("last_seen_at"), 30, 54), event_through=latest_application.get("applied_date"), fetched_at=latest_seen.get("last_seen_at"), status_basis="row_observation_only", cadence="source intake nightly; mirror every 30 minutes", detail="Analysis uses applied_date; last_seen_at is row freshness metadata, not a terminal collector receipt"),
        source_clock_row(source_id="aggregate-snapshot", label="Aggregate dashboard", status=health_status(cache_row.get("updated_at"), 26, 54), event_through=stats.get("permits_fresh"), fetched_at=cache_row.get("updated_at"), status_basis="snapshot_updated_at", cadence="refresh after successful aggregate build", detail="Counts retain their visible update time when this snapshot is delayed"),
        source_clock_row(source_id="broward", label="Broward verified instruments", status=verified_clerk_status(verified_event_time, verified_system_time), verification="verified", event_through=verified_event_time, fetched_at=verified_system_time, health_receipt_at=verified_system_time, health_receipt_status=verified_clerk_run.get("parse_status"), status_basis="event_and_authoritative_terminal_run" if verified_system_time else "no_authoritative_terminal_receipt", cadence="SFTP check daily at 9:30 AM plus weekday catch-up", detail=verified_detail),
        source_clock_row(source_id="clerk-preliminary", label="Broward preliminary recordings", status=preliminary_clerk_status(preliminary_event_time, preliminary_clerk_run), verification="preliminary", event_through=preliminary_event_time, fetched_at=preliminary_fetched_at, health_receipt_at=preliminary_receipt_at, health_receipt_status=preliminary_clerk_run.get("status"), status_basis=preliminary_status_basis, cadence="AcclaimWeb at noon, 7 PM and 10:30 PM America/Detroit; no hourly or launch-on-load collection", detail=preliminary_detail),
        source_clock_row(source_id="permit-enrichment", label="Permit enrichment", status=health_status(latest_enriched.get("last_enriched_at"), 30, 54), fetched_at=latest_enriched.get("last_enriched_at"), status_basis="processing_clock_only", cadence="continuous queue after permit intake", detail="This is a processing clock, not an event-coverage or terminal-receipt claim; parcel and application clocks remain separate"),
        source_clock_row(source_id="property-transfer-snapshot", label="Deed / parcel snapshot", status=transfer_snapshot_status, event_through=transfer_freshness.get("snapshot_event_through"), health_receipt_at=transfer_receipt.get("system_time"), health_receipt_status=transfer_receipt.get("status"), status_basis="snapshot_freshness_and_terminal_health", cadence="weekdays after verified Clerk catch-up", detail=(f"snapshot lag {transfer_freshness.get('snapshot_lag_business_days')} business day(s) · verified source age {transfer_freshness.get('source_age_business_days')}" if transfer_freshness else "Freshness view unavailable; current deed modules stay suppressed")),
        source_clock_row(source_id="pdmr", label="Preliminary Development Meeting Request (PDMR)", status=pdmr_status, fetched_at=pdmr_collector.get("finished_at"), health_receipt_at=pdmr_health.get("generated_at"), health_receipt_status=pdmr_health.get("health_status"), status_basis="scheduled_terminal_receipts_and_four_table_parity" if pdmr_verified else "hash_bound_health_without_complete_natural_proof" if pdmr_health else "no_valid_terminal_health_receipt", cadence="collector 05:00/06:15 plus weekday 15:15 ET; mirror :20/:50; health every 15 minutes", detail=pdmr_detail, metrics=pdmr_health, receipt=pdmr_health.get("receipt") if pdmr_health else None),
        external_source_row("fdep", "FDEP environmental permits", external_health.get("fdep_erp", {}), "daily at 9:20 UTC"),
        external_source_row("faa", "FAA obstruction cases", external_health.get("faa_oeaaa", {}), "daily at 9:40 UTC"),
        source_clock_row(source_id="meetings", label="Meeting watch", status=("unavailable" if meetings.get("partial") else health_status(meetings.get("updated_at"), .5, 2)), fetched_at=meetings.get("updated_at"), status_basis="source_check_clock", cadence="Legistar every 15 minutes; DRC and industry editorially checked", detail=f"{len(meetings.get('meetings', []))} upcoming rooms · every row links to its public source"),
        source_clock_row(source_id="sunbiz", label="Sunbiz", status=editorial_receipt_status(sunbiz_receipt), event_through=sunbiz_receipt.get("event_through"), health_receipt_at=sunbiz_receipt.get("system_time"), health_receipt_status=sunbiz_receipt.get("status"), status_basis="terminal_editorial_receipt", source_through=sunbiz_receipt.get("source_through"), cadence="raw ingest nightly; exact matching in enrichment; health evaluated hourly", detail=sunbiz_receipt.get("detail") or "No sanitized private-corpus receipt is available"),
    ]
    source_rows.extend(
        {
            "id": "editorial-" + str(row.get("component") or "unknown"),
            "label": "Editorial · " + str(row.get("component") or "unknown"),
            "status": editorial_receipt_status(row),
            "event_through": row.get("event_through"),
            "fetched_at": None,
            "health_receipt_at": row.get("system_time"),
            "health_receipt_status": row.get("status"),
            "status_basis": "terminal_editorial_receipt",
            "system_time": row.get("system_time"),
            "cadence": "durable database schedule",
            "detail": row.get("detail") or "No run detail",
        }
        for row in editorial_health
    )
    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "sources": source_rows,
        "errors": errors,
        "contract": (
            "Event-through, row-fetch and terminal health-receipt clocks are separate. "
            "A row or timer clock never proves a successful collector run; missing terminal "
            "receipts remain visibly absent."
        ),
    }
    return payload



def cms_request(path: str) -> dict[str, Any]:
    headers = {
        "Accept": "application/json",
        "User-Agent": "FloridaSignalPreview/1.0 (approved-public-content-adapter)",
    }
    if CMS_TOKEN:
        headers["Authorization"] = f"Bearer {CMS_TOKEN}"
    separator = "&" if "?" in path else "?"
    request = urllib.request.Request(f"{CMS_BASE_URL}{path}{separator}market={quote(CMS_MARKET)}&city={quote(CMS_CITY)}", headers=headers)
    with urllib.request.urlopen(request, timeout=10) as response:
        raw = response.read(2_000_000)
    payload = json.loads(raw.decode("utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("CMS response must be an object")
    return payload


def normalized_source_links(item: dict[str, Any]) -> list[str]:
    links = item.get("source_links") or item.get("sources") or []
    if isinstance(links, str):
        links = [links]
    normalized = [str(link).strip() for link in links if is_public_http_url(link)]
    direct = item.get("source_url")
    if is_public_http_url(direct) and direct not in normalized:
        normalized.append(str(direct).strip())
    return normalized


def normalize_taxonomy_values(value: Any, namespace: str) -> list[str]:
    """Return stable machine tags while preserving a clean editorial vocabulary."""
    if value is None:
        return []
    values = value if isinstance(value, list) else [value]
    tags: list[str] = []
    for raw in values:
        text = str(raw).strip().lower()
        if not text:
            continue
        if ":" in text:
            supplied_namespace, text = text.split(":", 1)
            namespace_value = re.sub(r"[^a-z0-9-]", "", supplied_namespace) or namespace
        else:
            namespace_value = namespace
        slug = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
        if slug:
            tags.append(f"{namespace_value}:{slug}")
    return list(dict.fromkeys(tags))


def normalized_story_taxonomy(item: dict[str, Any]) -> dict[str, list[str]]:
    market = str(item.get("market") or CMS_MARKET or "broward").strip().lower()
    county = str(item.get("county") or ("broward-county" if market == "broward" else "")).strip().lower()
    city = str(item.get("city") or "").strip().lower()
    taxonomy = {
        "market": normalize_taxonomy_values([market], "market"),
        "county": normalize_taxonomy_values([county], "county"),
        "city": normalize_taxonomy_values([city], "city"),
        "topic": normalize_taxonomy_values(item.get("topic_tags") or item.get("tags"), "topic"),
        "geography": normalize_taxonomy_values(item.get("geography_tags") or item.get("places") or item.get("neighborhoods"), "geography"),
        "entity": normalize_taxonomy_values(item.get("entity_tags") or item.get("entities"), "entity"),
        "source": normalize_taxonomy_values(item.get("source_tags"), "source"),
        "audience": normalize_taxonomy_values(item.get("audience_tags"), "audience"),
        "urgency": normalize_taxonomy_values(item.get("urgency_tags") or item.get("urgency"), "urgency"),
        "neighborhood": normalize_taxonomy_values([item.get("neighborhood")] if item.get("neighborhood") else [], "neighborhood"),
        "zip": normalize_taxonomy_values([item.get("zip")] if item.get("zip") else [], "zip"),
    }
    if not taxonomy["source"]:
        taxonomy["source"] = ["source:florida-desk"]
    if not taxonomy["audience"]:
        taxonomy["audience"] = ["audience:development-intelligence"]
    return taxonomy


def normalize_wire_story(item: dict[str, Any], endpoint: str) -> dict[str, Any] | None:
    if item.get("internal_preview") is True or item.get("excluded") is True:
        return None
    if str(item.get("unresolved_issues") or "").strip():
        return None
    city = str(item.get("city") or "").strip().lower()
    if city != CMS_CITY:
        return None
    statuses = [str(item.get(field)).strip().lower() for field in ("review_status", "status")
                if item.get(field) is not None and str(item.get(field)).strip()]
    approved_at = item.get("wire_approved_at") or item.get("approved_at") or item.get("published_at")
    endpoint_path = endpoint.split("?", 1)[0]
    # An old approval timestamp must not override a later hold/draft status.
    # Both public adapters require affirmative human approval evidence.
    if not statuses or any(status not in {"approved", "published", "cleared"} for status in statuses) or not parse_source_time(approved_at):
        return None
    if endpoint_path == "/api/tracker-feed.json" and item.get("tracker_eligible") is not True:
        return None
    headline = str(item.get("headline") or item.get("title") or "").strip()
    summary = str(item.get("summary") or item.get("why_it_matters") or item.get("dek") or "").strip()
    sources = normalized_source_links(item)
    if not headline or not sources:
        return None
    meeting = item.get("meeting") if isinstance(item.get("meeting"), dict) else {}
    taxonomy = normalized_story_taxonomy(item)
    tags = list(dict.fromkeys(tag for values in taxonomy.values() for tag in values))
    topic_label = taxonomy["topic"][0].split(":", 1)[1].replace("-", " ").title() if taxonomy["topic"] else "Approved desk brief"
    return {
        "id": str(item.get("id") or item.get("packet_id") or hashlib.sha256((headline + sources[0]).encode()).hexdigest()[:16]),
        "market": str(item.get("market") or CMS_MARKET or "broward").strip().lower(),
        "county": str(item.get("county") or "broward-county").strip().lower(),
        "city": city,
        "title": headline,
        "summary": summary,
        "published_at": approved_at or item.get("generated_at") or item.get("updated_at"),
        "source": str(meeting.get("body") or item.get("municipality") or item.get("county") or "Florida Signal Desk"),
        "source_url": sources[0],
        "source_links": sources,
        "category": topic_label,
        "tags": tags,
        "taxonomy": taxonomy,
        "lat": item.get("lat"),
        "lon": item.get("lon"),
        "neighborhood": item.get("neighborhood"),
        "zip": item.get("zip"),
        "review_status": "approved",
        "slug": str(item.get("slug") or ""),
        "body": str(item.get("body") or item.get("story_body") or "")[:100000],
        "byline": str(item.get("byline") or "Florida Signal Desk")[:120],
        "event_date": item.get("event_date"),
        "updated_at": item.get("updated_at") or approved_at,
        "hero_image": item.get("hero_image") if is_public_http_url(item.get("hero_image")) else None,
    }


def cleared_recon_items(payload: dict[str, Any]) -> list[dict[str, Any]]:
    required = ("meeting_title", "meeting_date", "item_number", "property_address", "source_url")
    items: list[dict[str, Any]] = []
    for item in payload.get("items", []):
        if not isinstance(item, dict) or item.get("editor_status") != "cleared":
            continue
        if not all(item.get(field) for field in required) or not is_public_http_url(item.get("source_url")):
            continue
        if not isinstance(item.get("lat"), (int, float)) or not isinstance(item.get("lon"), (int, float)):
            continue
        enriched = dict(item)
        enriched["market"] = str(item.get("market") or CMS_MARKET or "broward").strip().lower()
        enriched["county"] = str(item.get("county") or "broward-county").strip().lower()
        enriched["city"] = str(item.get("city") or CMS_CITY or "fort-lauderdale").strip().lower()
        if enriched["city"] != CMS_CITY:
            continue
        geography = [f"market:{enriched['market']}", f"county:{enriched['county']}", f"city:{enriched['city']}"]
        if enriched.get("neighborhood"):
            neighborhood_slug = re.sub(r"[^a-z0-9]+", "-", str(enriched["neighborhood"]).lower()).strip("-")
            if neighborhood_slug:
                geography.append(f"neighborhood:{neighborhood_slug}")
        if enriched.get("zip"):
            geography.append(f"zip:{enriched['zip']}")
        enriched["geography_tags"] = list(dict.fromkeys(geography + list(enriched.get("geography_tags") or [])))
        items.append(enriched)
    return items


def cms_payload() -> dict[str, Any]:
    """Read only content already approved for public downstream distribution."""
    if not CMS_BASE_URL:
        return {
            "configured": False,
            "connected": False,
            "stories": [],
            "agenda_recon_items": [],
            "source_endpoint": None,
            "market": CMS_MARKET,
            "city": CMS_CITY,
            "gate": "approved-only; internal desk queues are never queried",
        }
    now = time.time()
    with _cms_lock:
        if _cms_cache["payload"] is not None and now - float(_cms_cache["at"]) < 60:
            return _cms_cache["payload"]
        stories: list[dict[str, Any]] = []
        endpoint_used: str | None = None
        error_message: str | None = None
        for endpoint, key in (("/api/wire/packets", "packets"), ("/api/tracker-feed.json", "stories")):
            try:
                upstream = cms_request(endpoint)
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, ValueError) as error:
                error_message = type(error).__name__
                continue
            candidates = upstream.get(key) or upstream.get("items") or []
            if not isinstance(candidates, list):
                continue
            stories = [story for story in (normalize_wire_story(item, endpoint) for item in candidates if isinstance(item, dict)) if story]
            endpoint_used = endpoint
            break

        recon_items: list[dict[str, Any]] = []
        try:
            recon_items = cleared_recon_items(cms_request("/api/agenda-recon"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, ValueError):
            pass

        payload = {
            "configured": True,
            "connected": endpoint_used is not None,
            "stories": stories[:12],
            "agenda_recon_items": recon_items,
            "source_endpoint": endpoint_used,
            "market": CMS_MARKET,
            "city": CMS_CITY,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "gate": "WirePacket approved-only, then tracker-eligible fallback; never /api/stories",
            "error": None if endpoint_used else error_message or "No supported public endpoint",
        }
        _cms_cache.update({"at": now, "payload": payload})
        return payload


def agenda_recon_payload() -> dict[str, Any]:
    """Publish only source-backed agenda properties cleared for the public map."""
    meetings = meeting_payload()
    stored: dict[str, Any] = {"items": [], "updated_at": None}
    if AGENDA_RECON_PATH.exists():
        try:
            stored = json.loads(AGENDA_RECON_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            stored = {"items": [], "updated_at": None}
    items = cleared_recon_items(stored)
    remote_items = cms_payload().get("agenda_recon_items", []) if CMS_BASE_URL else []
    seen = {str(item.get("source_hash") or item.get("source_url")) for item in items}
    for item in remote_items:
        fingerprint = str(item.get("source_hash") or item.get("source_url"))
        if fingerprint not in seen:
            items.append(item)
            seen.add(fingerprint)
    published_packets = [meeting for meeting in meetings["meetings"] if meeting.get("agenda_available")]
    return {
        "rooms_watched": len(meetings["meetings"]),
        "packets_posted": len(published_packets),
        "properties_cleared": len(items),
        "items": items,
        "updated_at": stored.get("updated_at") or meetings["updated_at"],
        "rule": "Official packet + extracted address/folio + source link + coordinates + editor_status=cleared",
    }


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DB_PATH) as connection:
        connection.execute(
            """
            create table if not exists brief_subscribers (
              id integer primary key autoincrement,
              email text not null unique collate nocase,
              zip_code text,
              source text not null default 'website',
              status text not null default 'active',
              created_at text not null,
              updated_at text not null
            )
            """
        )
        columns = {row[1] for row in connection.execute("pragma table_info(brief_subscribers)")}
        if "zip_code" not in columns:
            connection.execute("alter table brief_subscribers add column zip_code text")
        if "mailchimp_status" not in columns:
            connection.execute("alter table brief_subscribers add column mailchimp_status text not null default 'pending'")
        if "mailchimp_synced_at" not in columns:
            connection.execute("alter table brief_subscribers add column mailchimp_synced_at text")
        if "cities_json" not in columns:
            connection.execute("alter table brief_subscribers add column cities_json text not null default '[\"fort-lauderdale\"]'")
        if "interests_json" not in columns:
            connection.execute("alter table brief_subscribers add column interests_json text not null default '[\"development\",\"neighborhoods\",\"meetings\",\"property\",\"liens\",\"storm\"]'")
        if "utm_campaign" not in columns:
            connection.execute("alter table brief_subscribers add column utm_campaign text")
        if "utm_source" not in columns:
            connection.execute("alter table brief_subscribers add column utm_source text")
        if "utm_medium" not in columns:
            connection.execute("alter table brief_subscribers add column utm_medium text")
        connection.execute(
            """
            create table if not exists analytics_events (
              id integer primary key autoincrement,
              event_name text not null,
              page_path text not null,
              session_id text,
              properties_json text not null default '{}',
              created_at text not null
            )
            """
        )
        connection.execute("create index if not exists analytics_events_name_at on analytics_events (event_name, created_at)")
        connection.commit()


def rate_allowed(ip: str, hits_map: dict[str, list[float]] | None = None, window: int = RATE_WINDOW_SECONDS, limit: int = RATE_LIMIT) -> bool:
    now = time.time()
    store = hits_map if hits_map is not None else _rate_hits
    with _rate_lock:
        hits = [hit for hit in store.get(ip, []) if now - hit < window]
        if len(hits) >= limit:
            store[ip] = hits
            return False
        hits.append(now)
        store[ip] = hits
        return True


def subscribe_rate_allowed(ip: str) -> bool:
    return rate_allowed(ip, _subscribe_rate_hits, SUBSCRIBE_RATE_WINDOW_SECONDS, SUBSCRIBE_RATE_LIMIT)


def nhc_payload() -> dict[str, Any]:
    now = time.time()
    with _nhc_lock:
        if _nhc_cache["payload"] is not None and now - float(_nhc_cache["at"]) < 300:
            return _nhc_cache["payload"]
        request = urllib.request.Request(
            NHC_URL,
            headers={"User-Agent": "FloridaSignalPreview/1.0 (public-record intelligence)"},
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            payload = json.loads(response.read().decode("utf-8"))
        _nhc_cache.update({"at": now, "payload": payload})
        return payload


def mailchimp_configured() -> bool:
    return bool(MAILCHIMP_API_KEY and MAILCHIMP_SERVER_PREFIX and MAILCHIMP_AUDIENCE_ID)


def sanitize_utm(value: Any) -> str:
    cleaned = UTM_VALUE_RE.sub("", str(value or "").strip())[:80]
    return cleaned


def mailchimp_upsert(
    email: str,
    zip_code: str,
    cities: list[str],
    interests: list[str],
    attribution: dict[str, str] | None = None,
) -> bool:
    """Add a new consented signup to Mailchimp as subscribed. Never mutate an existing contact."""
    if not mailchimp_configured():
        return False
    # Mailchimp member IDs are MD5(lowercase email). Normalize here so mixed-case
    # resubmits of an existing contact cannot hash to a different member.
    email = email.strip().lower()
    member_hash = hashlib.md5(email.encode("utf-8")).hexdigest()  # Mailchimp's documented member key.
    url = f"https://{MAILCHIMP_SERVER_PREFIX}.api.mailchimp.com/3.0/lists/{MAILCHIMP_AUDIENCE_ID}/members/{member_hash}"
    basic = base64.b64encode(f"florida-signal:{MAILCHIMP_API_KEY}".encode("utf-8")).decode("ascii")
    headers = {
        "Accept": "application/json",
        "Authorization": f"Basic {basic}",
        "Content-Type": "application/json",
        "User-Agent": "FloridaSignalPreview/1.0 (consented-signup-upsert)",
    }
    lookup = urllib.request.Request(url, method="GET", headers=headers)
    try:
        with urllib.request.urlopen(lookup, timeout=12) as response:
            if 200 <= response.status < 300:
                return True  # Already on the audience — leave status and fields untouched.
    except urllib.error.HTTPError as error:
        if error.code != 404:
            return False
    except (urllib.error.URLError, TimeoutError):
        return False
    merge_fields = {MAILCHIMP_ZIP_MERGE_TAG: zip_code} if MAILCHIMP_ZIP_MERGE_TAG else {}
    if MAILCHIMP_CITIES_MERGE_TAG:
        merge_fields[MAILCHIMP_CITIES_MERGE_TAG] = ", ".join(cities)
    if MAILCHIMP_INTERESTS_MERGE_TAG:
        merge_fields[MAILCHIMP_INTERESTS_MERGE_TAG] = ", ".join(interests)
    attrs = attribution or {}
    if MAILCHIMP_UTM_CAMPAIGN_TAG and attrs.get("utm_campaign"):
        merge_fields[MAILCHIMP_UTM_CAMPAIGN_TAG] = attrs["utm_campaign"]
    if MAILCHIMP_UTM_SOURCE_TAG and attrs.get("utm_source"):
        merge_fields[MAILCHIMP_UTM_SOURCE_TAG] = attrs["utm_source"]
    if MAILCHIMP_UTM_MEDIUM_TAG and attrs.get("utm_medium"):
        merge_fields[MAILCHIMP_UTM_MEDIUM_TAG] = attrs["utm_medium"]
    body = json.dumps(
        {
            "email_address": email,
            "status_if_new": "subscribed",
            "merge_fields": merge_fields,
        }
    ).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        method="PUT",
        headers=headers,
    )
    try:
        with urllib.request.urlopen(request, timeout=12) as response:
            return 200 <= response.status < 300
    except (urllib.error.URLError, TimeoutError):
        return False


class FloridaSignalHandler(SimpleHTTPRequestHandler):
    server_version = "FloridaSignalPreview/1.0"

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        origin = self.headers.get("Origin", "").rstrip("/")
        if self.path.startswith("/api/") and origin in PUBLIC_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Vary", "Origin")
        if self.path.endswith((".html", ".js", ".css")) or self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self) -> None:  # noqa: N802
        route = urlparse(self.path).path
        origin = self.headers.get("Origin", "").rstrip("/")
        if route.startswith("/api/") and origin in PUBLIC_ORIGINS:
            self.send_response(HTTPStatus.NO_CONTENT)
        else:
            self.send_response(HTTPStatus.FORBIDDEN)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def client_ip(self) -> str:
        peer = self.client_address[0]
        if peer in {"127.0.0.1", "::1"}:
            forwarded = self.headers.get("X-Forwarded-For", "").split(",", 1)[0].strip()
            if forwarded:
                return forwarded[:64]
        return peer

    def json_response(self, payload: dict[str, Any], status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        route = parsed.path
        if route == "/api/health":
            self.json_response(
                {
                    "ok": True,
                    "service": "florida-signal-preview",
                    "at": datetime.now(timezone.utc).isoformat(),
                    "cms_configured": bool(CMS_BASE_URL),
                    "mailchimp_configured": mailchimp_configured(),
                }
            )
            return
        if route == "/api/data-health":
            try:
                self.json_response(data_health_payload())
            except Exception as error:  # Health reporting must fail closed, never invent green.
                self.json_response({"error": "Data health unavailable", "detail": type(error).__name__, "sources": []}, HTTPStatus.BAD_GATEWAY)
            return
        if route == "/api/storms":
            try:
                self.json_response(nhc_payload())
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
                self.json_response({"error": "NHC feed unavailable", "detail": str(error)}, HTTPStatus.BAD_GATEWAY)
            return
        if route == "/api/site-mode":
            payload: dict[str, Any] = {"storm_watch": "off", "headline": "Florida Signal Storm Watch", "editor_note": "", "updated_at": None}
            try:
                loaded = json.loads(SITE_MODE_PATH.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    payload.update(loaded)
            except (OSError, json.JSONDecodeError):
                pass
            if STORM_MODE_OVERRIDE in {"on", "off"}:
                payload["storm_watch"] = STORM_MODE_OVERRIDE
                payload["control_source"] = "environment"
            else:
                payload["control_source"] = "site-mode"
            self.json_response(payload)
            return
        if route == "/api/meetings":
            self.json_response(meeting_payload())
            return
        if route == "/api/agenda-recon":
            self.json_response(agenda_recon_payload())
            return
        if route == "/api/cms":
            self.json_response(cms_payload())
            return
        if route in LEGACY_PUBLIC_ROUTES:
            destination = LEGACY_PUBLIC_ROUTES[route]
            if parsed.query:
                destination += "?" + parsed.query
            self.send_response(HTTPStatus.MOVED_PERMANENTLY)
            self.send_header("Location", destination)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        first_segment = route.split("/")[1] if route.startswith("/") and len(route.split("/")) > 1 else ""
        if first_segment in BROWARD_CITIES and first_segment != ACTIVE_CITY:
            self.path = "/_templates/city-coming-soon.html"
            super().do_GET()
            return
        super().do_GET()

    def do_POST(self) -> None:  # noqa: N802
        route = self.path.split("?", 1)[0]
        if route == "/api/events":
            try:
                content_length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                content_length = 0
            if content_length <= 0 or content_length > 4096:
                self.json_response({"error": "Invalid event body"}, HTTPStatus.BAD_REQUEST)
                return
            try:
                payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                self.json_response({"error": "Invalid JSON"}, HTTPStatus.BAD_REQUEST)
                return
            event_name = str(payload.get("event", "")).strip().lower()
            page_path = str(payload.get("page", "/")).strip()[:300]
            session_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(payload.get("session_id", "")))[:80]
            if not re.fullmatch(r"[a-z0-9_]{2,64}", event_name) or not page_path.startswith("/"):
                self.json_response({"error": "Invalid event"}, HTTPStatus.UNPROCESSABLE_ENTITY)
                return
            allowed_keys = {"action", "placement", "record_type", "source", "mode", "device", "section", "result_count", "share_type", "page_name", "status", "method", "utm_campaign", "utm_source", "utm_medium"}
            incoming = payload.get("properties") if isinstance(payload.get("properties"), dict) else {}
            properties: dict[str, Any] = {}
            for key, value in incoming.items():
                if key not in allowed_keys or not isinstance(value, (str, int, float, bool)):
                    continue
                properties[key] = value[:120] if isinstance(value, str) else value
            created_at = datetime.now(timezone.utc).isoformat()
            with sqlite3.connect(DB_PATH) as connection:
                connection.execute(
                    "insert into analytics_events (event_name, page_path, session_id, properties_json, created_at) values (?, ?, ?, ?, ?)",
                    (event_name, page_path, session_id or None, json.dumps(properties, separators=(",", ":")), created_at),
                )
                connection.commit()
            self.json_response({"ok": True}, HTTPStatus.CREATED)
            return
        if route != "/api/subscribe":
            self.json_response({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_length = 0
        if content_length <= 0 or content_length > MAX_BODY:
            self.json_response({"error": "Invalid request body"}, HTTPStatus.BAD_REQUEST)
            return
        try:
            payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.json_response({"error": "Invalid JSON"}, HTTPStatus.BAD_REQUEST)
            return
        if str(payload.get("company_website", "")).strip():
            print(
                "[subscribe] honeypot discarded ip=%s ts=%s"
                % (self.client_ip(), datetime.now(timezone.utc).isoformat()),
                flush=True,
            )
            self.json_response(
                {
                    "ok": True,
                    "existing": False,
                    "mailchimp_synced": True,
                    "delivery": "synced",
                    "cities": ["fort-lauderdale"],
                    "interests": sorted(BRIEF_INTERESTS),
                },
                HTTPStatus.OK,
            )
            return
        if not subscribe_rate_allowed(self.client_ip()):
            print(
                "[subscribe] rate_limited ip=%s ts=%s"
                % (self.client_ip(), datetime.now(timezone.utc).isoformat()),
                flush=True,
            )
            self.json_response({"error": "Please wait a minute and try again."}, HTTPStatus.TOO_MANY_REQUESTS)
            return
        email = str(payload.get("email", "")).strip().lower()
        zip_code = str(payload.get("zip", "")).strip()
        raw_cities = payload.get("cities")
        cities = list(dict.fromkeys(str(city).strip().lower() for city in raw_cities)) if isinstance(raw_cities, list) else []
        raw_interests = payload.get("interests")
        interests = list(dict.fromkeys(str(interest).strip().lower() for interest in raw_interests)) if isinstance(raw_interests, list) else sorted(BRIEF_INTERESTS)
        source = re.sub(r"[^a-zA-Z0-9_-]", "", str(payload.get("source", "website")))[:64] or "website"
        attribution = {
            "utm_campaign": sanitize_utm(payload.get("utm_campaign")),
            "utm_source": sanitize_utm(payload.get("utm_source")),
            "utm_medium": sanitize_utm(payload.get("utm_medium")),
        }
        attribution = {key: value for key, value in attribution.items() if value}
        if len(email) > 254 or not EMAIL_RE.match(email):
            self.json_response({"error": "Enter a valid email address."}, HTTPStatus.UNPROCESSABLE_ENTITY)
            return
        if not ZIP_RE.match(zip_code):
            self.json_response({"error": "Enter a valid ZIP code."}, HTTPStatus.UNPROCESSABLE_ENTITY)
            return
        if not cities or any(city not in BROWARD_CITIES for city in cities):
            self.json_response({"error": "Choose at least one valid Broward city."}, HTTPStatus.UNPROCESSABLE_ENTITY)
            return
        if not interests or any(interest not in BRIEF_INTERESTS for interest in interests):
            self.json_response({"error": "Choose at least one valid intelligence topic."}, HTTPStatus.UNPROCESSABLE_ENTITY)
            return
        cities_json = json.dumps(cities, separators=(",", ":"))
        interests_json = json.dumps(interests, separators=(",", ":"))
        now = datetime.now(timezone.utc).isoformat()
        with sqlite3.connect(DB_PATH) as connection:
            existing = connection.execute(
                "select id from brief_subscribers where email = ?", (email,)
            ).fetchone()
            if existing:
                connection.execute(
                    "update brief_subscribers set status = 'active', zip_code = ?, cities_json = ?, interests_json = ?, source = ?, utm_campaign = ?, utm_source = ?, utm_medium = ?, updated_at = ? where id = ?",
                    (
                        zip_code,
                        cities_json,
                        interests_json,
                        source,
                        attribution.get("utm_campaign"),
                        attribution.get("utm_source"),
                        attribution.get("utm_medium"),
                        now,
                        existing[0],
                    ),
                )
            else:
                connection.execute(
                    "insert into brief_subscribers (email, zip_code, cities_json, interests_json, source, utm_campaign, utm_source, utm_medium, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (
                        email,
                        zip_code,
                        cities_json,
                        interests_json,
                        source,
                        attribution.get("utm_campaign"),
                        attribution.get("utm_source"),
                        attribution.get("utm_medium"),
                        now,
                        now,
                    ),
                )
            connection.commit()
        mailchimp_synced = mailchimp_upsert(email, zip_code, cities, interests, attribution)
        sync_status = "synced" if mailchimp_synced else ("pending" if mailchimp_configured() else "local_only")
        with sqlite3.connect(DB_PATH) as connection:
            connection.execute(
                "update brief_subscribers set mailchimp_status = ?, mailchimp_synced_at = ? where email = ?",
                (sync_status, now if mailchimp_synced else None, email),
            )
            connection.commit()
        self.json_response(
            {"ok": True, "existing": bool(existing), "mailchimp_synced": mailchimp_synced, "delivery": sync_status, "cities": cities, "interests": interests},
            HTTPStatus.OK if existing else HTTPStatus.CREATED,
        )

    def log_message(self, format_string: str, *args: Any) -> None:
        print("[%s] %s" % (self.log_date_time_string(), format_string % args), flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Florida Signal public site and API service")
    parser.add_argument("--host", "--bind", dest="host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    init_db()
    server = ThreadingHTTPServer((args.host, args.port), FloridaSignalHandler)
    print(f"Florida Signal preview: http://{args.host}:{args.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
