"""Select and publish verified city meetings from the existing calendar API."""
import hashlib
import json
import re
from datetime import date, datetime, timedelta, timezone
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


def meeting_item(doc, row, home):
    day = date.fromisoformat(row["date"])
    starts = instant(row["starts_at"])
    label = day.strftime("%a, %b. %-d") + (starts.strftime(" · %-I:%M %p ET") if starts else " · Time TBA")
    attrs = {"data-ribbon-item" if home else "data-calendar-item": "", "data-official-meeting": "",
             "class": "ribbon-item" if home else "meeting-list-item"}
    for field in ("starts_at", "date", "time_precision", "status", "verified_at"):
        attrs["data-" + field.replace("_", "-")] = row[field]
    item = doc.new_tag("div" if home else "article", attrs=attrs)
    link = doc.new_tag("a", href=row["details_url"], attrs={"class": "ribbon-title" if home else "text-link",
                                                            "target": "_blank", "rel": "noopener"})
    link.string = row["title"]
    if home:
        item.append(link)
    else:
        heading = doc.new_tag("h2")
        heading.append(link)
        item.append(heading)
    meta = doc.new_tag("p", attrs={"class": "ribbon-meta" if home else "eyebrow"})
    clock = doc.new_tag("time", datetime=row["starts_at"] or row["date"])
    clock.string = label
    meta.append(clock)
    meta.append(" · Agenda posted" if row["agenda_available"] else " · Official calendar")
    item.append(meta)
    return item


def visible_item(item, now):
    if item.get("data-status", "scheduled") != "scheduled" or not fresh(item.get("data-verified-at"), now):
        return False
    if item.get("data-time-precision") == "date":
        try:
            return date.fromisoformat(item.get("data-date", "")) >= now.astimezone(ZONE).date()
        except ValueError:
            return False
    starts = instant(item.get("data-starts-at"))
    return starts is not None and starts > now


def refresh_meetings(site, payload, *, now=None):
    from bs4 import BeautifulSoup

    now = now or datetime.now(timezone.utc)
    selected = choose_snapshot(payload, now=now)
    rows = [r for r in selected["meetings"] if r["status"] == "scheduled"] if selected else []
    for page in (site / "index.html", site / "meetings/index.html"):
        if not page.is_file():
            continue
        home = page.parent == site
        doc = BeautifulSoup(page.read_text(), "html.parser")
        stage = doc.select_one('[data-ribbon-lane="meetings"] .ribbon-stage' if home else "[data-meeting-list]")
        if stage is None:
            continue
        note = doc.select_one("[data-calendar-verification]")
        if note is not None:
            note.clear()
            if selected:
                if selected["official_calendar_complete"]:
                    checked = instant(selected["updated_at"])
                    note.append("Calendar last verified ")
                else:
                    checked = max(instant(row["verified_at"]) for row in selected["meetings"])
                    note.append("Most recent listing verified ")
                stamp = doc.new_tag("time", datetime=checked.isoformat())
                stamp.string = checked.astimezone(ZONE).strftime("%b %-d, %Y at %-I:%M %p ET")
                note.append(stamp)
                note.append(". ")
            else:
                note.append("Current calendar verification is unavailable. ")
            note.append("All meeting times are Eastern.")
        selector = "[data-ribbon-item]" if home else "[data-calendar-item]"
        for item in stage.select(selector):
            official_link = next((a for a in item.select("a[href]") if official_details(a["href"])), None)
            if item.has_attr("data-official-meeting") or official_link is not None:
                if (selected is not None or official_link is None or not visible_item(item, now)
                        or CANCELLED.search(item.get_text(" ", strip=True))):
                    item.decompose()
        for i, row in enumerate(rows[:8]):
            stage.insert(i, meeting_item(doc, row, home))
        shown = 0
        for item in stage.select(selector):
            valid = visible_item(item, now)
            if valid and (not home or shown == 0):
                item.attrs.pop("hidden", None)
            else:
                item["hidden"] = ""
            shown += int(valid)
        empty = stage.select_one("[data-ribbon-empty]" if home else "[data-calendar-empty]")
        if empty is not None:
            if selected and selected["official_calendar_complete"] and not rows:
                checked = instant(selected["updated_at"]).astimezone(ZONE)
                link = empty.find("a", href=True)
                if link:
                    link.extract()
                empty.clear()
                empty.append(checked.strftime("No upcoming meetings from the city boards we track on Legistar in the 30-day window checked %b %-d, %-I:%M %p ET. "))
                if link:
                    empty.append(link)
            if shown:
                empty["hidden"] = ""
            else:
                empty.attrs.pop("hidden", None)
        if home:
            lane = stage.find_parent(attrs={"data-ribbon-lane": "meetings"})
            count = lane.select_one("[data-ribbon-count]")
            if count is not None:
                count.string = f"1 / {shown}" if shown else "—"
            for control in lane.select("[data-ribbon-prev],[data-ribbon-next],[data-ribbon-pause]"):
                if shown < 2:
                    control["disabled"] = ""
                else:
                    control.attrs.pop("disabled", None)
        page.write_text(str(doc))
