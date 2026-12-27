"""Select and publish verified city meetings.

The city's meeting data service keeps returning records the city has deleted from its
public site. On Dec. 26, 2026 it listed three; all three public pages answered "410 Gone"
and two carried dates the boards never set. So a row from that service is published only
when the city has posted an agenda for it, or when the same date and time appears in
city_calendar.json, which is checked by hand against the city's own pages.
"""
import hashlib
import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

ZONE = ZoneInfo("America/New_York")
MAX_AGE = timedelta(hours=36)
OFFICIAL_HOST = "fortlauderdale.legistar.com"
CANCELLED = re.compile(r"\b(?:cancell?ed|postponed)\b", re.I)


def instant(value):
    if not isinstance(value, str) or "T" not in value:
        return None
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return result if result.utcoffset() is not None else None


def fresh(value, now):
    timestamp = instant(value)
    return timestamp is not None and timedelta(0) <= now - timestamp <= MAX_AGE


def official_details(value):
    if not isinstance(value, str) or re.search(r"[\s\\\x00-\x1f\x7f]", value):
        return False
    try:
        url = urlsplit(value)
    except ValueError:
        return False
    if url.scheme != "https" or url.netloc.lower() != OFFICIAL_HOST or url.path.lower() != "/meetingdetail.aspx":
        return False
    ids = [v for k, values in parse_qs(url.query, keep_blank_values=True).items()
           if k.lower() in ("id", "legid") for v in values]
    return bool(ids) and all(re.fullmatch(r"[1-9][0-9]*", v) for v in ids) and len(set(ids)) == 1


def normalize_row(row, now):
    # Other editorial sources retain their own source and verification in the shell.
    if row.get("source") not in (None, "Fort Lauderdale Legistar"):
        return None
    if not official_details(row.get("details_url")):
        raise ValueError("Unverified city meeting URL")
    title = row["title"].strip()
    if not title or len(title) > 200 or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", row["date"]):
        raise ValueError("Invalid meeting identity or date")
    day = date.fromisoformat(row["date"])
    if not fresh(row.get("verified_at"), now):
        raise ValueError("Unverified meeting timestamp")
    if day < now.astimezone(ZONE).date():
        return None
    status = row.get("status", "scheduled")
    if status == "in session window":
        return None
    if status not in ("scheduled", "canceled", "cancelled", "postponed"):
        raise ValueError("Unknown meeting status")
    cancelled = status != "scheduled" or bool(CANCELLED.search(title))
    clock = row.get("time", "").strip()
    starts = None
    if clock.upper() not in ("", "TBA", "TBD"):
        starts = datetime.combine(day, datetime.strptime(clock, "%I:%M %p").time(), tzinfo=ZONE)
        if row.get("time_precision") == "date" or (row.get("starts_at") and instant(row["starts_at"]) != starts):
            raise ValueError("Conflicting meeting times")
        if starts <= now:
            return None
    elif row.get("time_precision") == "minute":
        raise ValueError("Missing meeting time")
    return {"title": title, "date": day.isoformat(), "starts_at": starts.isoformat() if starts else "",
            "time": clock if starts else "", "time_precision": "minute" if starts else "date",
            "verified_at": row["verified_at"], "status": "cancelled" if cancelled else "scheduled",
            "details_url": row["details_url"], "agenda_available": row.get("agenda_available") is True}


def normalized(payload, *, now=None):
    now = now or datetime.now(timezone.utc)
    if not isinstance(payload, dict) or payload.get("partial") is not False or not isinstance(payload.get("meetings"), list):
        return None
    complete = payload.get("official_calendar_complete") is True
    if (complete or "updated_at" in payload) and not fresh(payload.get("updated_at"), now):
        return None
    try:
        if complete and "official_watched_count" in payload:
            count = payload["official_watched_count"]
            if type(count) is not int or count != sum(row.get("source") == "Fort Lauderdale Legistar" for row in payload["meetings"]):
                return None
        rows = [normalize_row(row, now) for row in payload["meetings"]]
    except (AttributeError, KeyError, TypeError, ValueError):
        return None
    rows = [row for row in rows if row is not None]
    if not rows and not complete:
        return None
    return sorted(rows, key=lambda row: (row["date"], row["starts_at"] or "z", row["title"]))


def choose_snapshot(current, previous=None, *, now=None):
    now = now or datetime.now(timezone.utc)
    candidates = []
    for payload in (current, previous):
        rows = normalized(payload, now=now)
        if rows is None:
            continue
        snapshot = {"partial": False, "meetings": rows,
                    "official_calendar_complete": payload.get("official_calendar_complete") is True}
        if "updated_at" in payload:
            snapshot["updated_at"] = payload["updated_at"]
        checked = instant(payload.get("updated_at")) or max(instant(r["verified_at"]) for r in rows)
        candidates.append((checked, snapshot))
    return max(candidates, key=lambda entry: entry[0])[1] if candidates else None


def meeting_digest(payload):
    snapshot = choose_snapshot(payload)
    if snapshot is None:
        return None
    return hashlib.sha256(json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


# Each government and the pages of its own that a listing or a live stream may point to.
CITY_PAGES = {
    "Fort Lauderdale": ("https://www.fortlauderdale.gov/", "https://www.youtube.com/CityofFortLauderdale", "https://fortlauderdale.legistar.com/"),
    "Plantation": ("https://www.plantation.org/", "https://content.govdelivery.com/accounts/FLPLANTATION/"),
    "Pompano Beach": ("https://pompanobeachfl.gov/", "https://www.pompanobeachfl.gov/"),
    "Broward County": ("https://www.broward.org/",),
}
RUNNING = timedelta(hours=4)  # A streamed meeting stays listed this long after its set start.


def owned(government, url):
    return isinstance(url, str) and url.startswith(CITY_PAGES.get(government, ())) and not re.search(r"[\s\\\x00-\x1f\x7f]", url)


def reviewed(path=None, *, now=None):
    """Listings a person checked on the city's site. An expired check publishes nothing."""
    now = now or datetime.now(timezone.utc)
    data = json.loads((path or Path(__file__).with_name("city_calendar.json")).read_text())
    checked = instant(data["checked_at"])
    days = data["valid_days"]
    if checked is None or type(days) is not int or not 1 <= days <= 60 or checked > now + timedelta(minutes=5):
        raise ValueError("Invalid calendar check")
    if now - checked > timedelta(days=days):
        return []
    rows, seen = [], set()
    for row in data["meetings"]:
        day = date.fromisoformat(row["date"])
        clock = row["time"]
        starts = datetime.combine(day, datetime.strptime(clock, "%I:%M %p").time(), tzinfo=ZONE) if clock else None
        government, watch, agenda = row.get("government", "Fort Lauderdale"), row.get("watch", ""), row.get("agenda", "")
        if not owned(government, row["url"]) or not all(owned(government, link) for link in (watch, agenda) if link) or not row["title"].strip():
            raise ValueError("A listing needs a title and the government's own page")
        key = (government, row["title"].casefold(), row["date"], clock)
        if key in seen:
            raise ValueError("Duplicate listing")
        seen.add(key)
        if (starts and starts + (RUNNING if watch else timedelta(0)) <= now) or day < now.astimezone(ZONE).date():
            continue
        rows.append({"government": government, "watch_url": watch, "title": row["title"], "date": row["date"], "starts_at": starts.isoformat() if starts else "",
                     "time": clock, "time_precision": "minute" if starts else "date", "location": row.get("location", ""),
                     "verified_at": data["checked_at"], "valid_days": days, "status": "scheduled",
                     "details_url": row["url"], "agenda_url": agenda, "agenda_available": bool(agenda), "source": government if government.endswith("County") else "City of " + government})
    return rows


def same_body(one, two):
    one, two = one.casefold().strip(), two.casefold().strip()
    return one in two or two in one


def publishable(snapshot, listings, now):
    """One row per meeting. Returns the rows to publish and the feed rows held back."""
    # Two boards can meet at the same hour, so the title is part of the key.
    rows = {(r["date"], r["starts_at"], r["title"].casefold(), r["government"]): dict(r) for r in listings}
    held, added = [], set()
    for row in (snapshot or {}).get("meetings", []):
        key = (row["date"], row["starts_at"])
        same_day = [k for k, r in rows.items() if k[:2] == key and r["source"] == "City of Fort Lauderdale" and same_body(r["title"], row["title"])]
        if row["status"] != "scheduled":
            # A cancellation notice from the city removes the matching listing.
            for k in same_day:
                del rows[k]
            continue
        if same_day:
            if row["agenda_available"]:
                rows[same_day[0]].update(agenda_available=True, agenda_url=row["details_url"])
        elif row["agenda_available"]:
            name = (*key, row["title"].casefold(), "Fort Lauderdale")
            if name in added:
                continue
            added.add(name)
            rows[name] = {**row, "government": "Fort Lauderdale", "watch_url": "", "location": "", "valid_days": 0, "agenda_url": row["details_url"], "source": "Fort Lauderdale Legistar"}
        else:
            held.append(row)
    return sorted(rows.values(), key=lambda r: (r["date"], r["starts_at"] or "z", r["title"])), held


def clock_label(starts):
    hour = starts.strftime("%-I:%M").removesuffix(":00")
    return hour + (" a.m." if starts.hour < 12 else " p.m.") + " ET"


MONTHS = ("Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec.")


def day_label(day):
    return f"{day:%A}, {MONTHS[day.month - 1]} {day.day}"


def when_label(row):
    """Short date for tight places: "Jan. 5, 6 p.m." """
    day, starts = date.fromisoformat(row["date"]), instant(row["starts_at"])
    return f"{MONTHS[day.month - 1]} {day.day}" + (", " + clock_label(starts).removesuffix(" ET") if starts else "")


def meeting_item(doc, row):
    day = date.fromisoformat(row["date"])
    starts = instant(row["starts_at"])
    attrs = {"data-calendar-item": "", "data-official-meeting": "", "class": "meeting-list-item",
             "data-valid-days": str(row["valid_days"])}
    for field in ("starts_at", "date", "time_precision", "status", "verified_at"):
        attrs["data-" + field.replace("_", "-")] = row[field]
    if row.get("watch_url"):
        attrs["data-watch"] = ""
    item = doc.new_tag("article", attrs=attrs)
    square = doc.new_tag("div", attrs={"class": "in-date", "aria-hidden": "true"})
    square.append(MONTHS[day.month - 1])
    number = doc.new_tag("b")
    number.string = str(day.day)
    square.append(number)
    item.append(square)
    heading = doc.new_tag("h3")
    link = doc.new_tag("a", href=row["details_url"], attrs={"target": "_blank", "rel": "noopener"})
    # The place comes first and is marked, so people can find their own city at a glance.
    place = doc.new_tag("mark")
    place.string = row.get("government", "Fort Lauderdale")
    link.append(place)
    link.append(" " + row["title"])
    heading.append(link)
    item.append(heading)
    when = doc.new_tag("p")
    clock = doc.new_tag("time", datetime=row["starts_at"] or row["date"])
    clock.string = day_label(day) + (", " + clock_label(starts) if starts else ". The city has not listed a time.")
    when.append(clock)
    item.append(when)
    if row["location"]:
        where = doc.new_tag("p")
        where.string = row["location"]
        item.append(where)
    if row["agenda_available"] or row.get("watch_url"):
        actions = doc.new_tag("p", attrs={"class": "meet-actions"})
        for shown, url, label, name in ((row.get("watch_url"), row.get("watch_url"), "Watch live", "watch"), (row["agenda_available"], row["agenda_url"], "Inside the agenda", "agenda")):
            if shown:
                a = doc.new_tag("a", href=url, attrs={"class": "meet-" + name, "target": "_blank", "rel": "noopener"})
                a.string = label
                actions.append(a)
        item.append(actions)
    return item


def refresh_meetings(site, payload, *, now=None, calendar=None):
    from bs4 import BeautifulSoup

    now = now or datetime.now(timezone.utc)
    selected = choose_snapshot(payload, now=now)
    listings = reviewed(calendar, now=now)
    rows, held = publishable(selected, listings, now)
    for page, limit in ((site / "index.html", 5), (site / "meetings/index.html", 40)):
        if not page.is_file():
            continue
        doc = BeautifulSoup(page.read_text(), "html.parser")
        stage = doc.select_one("[data-meeting-list]")
        if stage is None:
            continue
        for item in stage.select("[data-calendar-item]"):
            item.decompose()
        for i, row in enumerate(rows[:limit]):
            stage.insert(i, meeting_item(doc, row))
        empty = stage.select_one("[data-calendar-empty]")
        if rows:
            empty["hidden"] = ""
        else:
            empty.attrs.pop("hidden", None)
        note = doc.select_one("[data-calendar-verification]")
        if note is not None:
            note.clear()
            if rows:
                checked = max(instant(r["verified_at"]) for r in rows)
                note.append("Checked ")
                stamp = doc.new_tag("time", datetime=checked.isoformat())
                local = checked.astimezone(ZONE)
                stamp.string = f"{MONTHS[local.month - 1]} {local.day}, {local.year}"
                note.append(stamp)
                note.append(". ")
            else:
                note.append("We have no current check of the city calendar. ")
            note.append("Times are Eastern.")
        page.write_text(str(doc))
    folder = site / "meetings"
    if folder.is_dir():
        (folder / "calendar.json").write_text(json.dumps({"calendar_url": "https://www.fortlauderdale.gov/Government/Departments/City-Clerks-Office/Upcoming-Public-Meetings", "meetings": rows}, separators=(",", ":")))
    for row in held:
        print("Held a city feed row with no agenda and no matching city listing:", row["title"], row["date"])
    return rows, held
