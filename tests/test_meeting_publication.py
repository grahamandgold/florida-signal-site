"""Publication checks use deterministic official-calendar fixtures and no network."""
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from http.client import IncompleteRead
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("meeting_snapshot", ROOT / "publication-client/meeting_snapshot.py")
calendar = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(calendar)
NOW = datetime(2026, 12, 12, 0, 15, tzinfo=timezone.utc)  # December 11 in Fort Lauderdale
URL = "https://fortlauderdale.legistar.com/MeetingDetail.aspx?From=RSS&LEGID=6042&GID=125"
PRIOR = (NOW - timedelta(hours=1)).isoformat()


def meeting(**changes):
    row = dict(title="City Commission", date="2026-12-15", time="1:30 PM",
               details_url=URL, status="scheduled", verified_at=PRIOR)
    row.update(changes)
    return row


def payload(*rows, **changes):
    data = dict(meetings=list(rows), partial=False, official_calendar_complete=True, updated_at=NOW.isoformat())
    data.update(changes)
    return data


class MeetingSnapshotTests(unittest.TestCase):
    def test_current_empty_is_distinct_from_unknown_and_removes_prior_meeting(self):
        previous = payload(meeting(), updated_at=PRIOR)
        empty = calendar.choose_snapshot(payload(), previous, now=NOW)
        self.assertEqual(empty, payload())
        self.assertEqual(calendar.choose_snapshot(None, empty, now=NOW), empty)
        self.assertIsNone(calendar.choose_snapshot(None, empty, now=NOW + timedelta(hours=37)))

    def test_partial_unclocked_future_stale_and_older_empty_preserve_history(self):
        previous = payload(meeting(), updated_at=PRIOR)
        old = calendar.choose_snapshot(previous, now=NOW)
        for current in (None, {}, payload(partial=True), payload(official_calendar_complete=False),
                        payload(updated_at=""), payload(updated_at="2026-12-12T00:15:00"),
                        payload(updated_at=(NOW + timedelta(minutes=1)).isoformat()),
                        payload(updated_at=(NOW - timedelta(hours=2)).isoformat()),
                        payload(updated_at=(NOW - timedelta(hours=37)).isoformat())):
            with self.subTest(current=current):
                self.assertEqual(calendar.choose_snapshot(current, previous, now=NOW), old)

    def test_legacy_snapshot_ages_from_original_receipt(self):
        prior = {"partial": False, "meetings": [meeting()]}
        stored = calendar.choose_snapshot(None, prior, now=NOW)
        self.assertEqual(stored["meetings"][0]["verified_at"], PRIOR)
        self.assertNotIn("updated_at", stored)
        self.assertIsNone(calendar.choose_snapshot(None, stored, now=NOW + timedelta(hours=36)))

    def test_cancelled_or_postponed_is_never_restored_as_scheduled(self):
        for changes in ({"status": "canceled"}, {"status": "postponed"}, {"title": "Commission — CANCELLED"}):
            with self.subTest(changes=changes):
                current = payload(meeting(**changes))
                selected = calendar.choose_snapshot(current, now=NOW)
                self.assertEqual(selected["meetings"][0]["status"], "cancelled")
                later = calendar.choose_snapshot(payload(partial=True), selected, now=NOW + timedelta(minutes=10))
                self.assertEqual(later["meetings"][0]["status"], "cancelled")

    def test_date_only_and_known_time_filter_on_the_actual_eastern_day(self):
        current = payload(meeting(date="2026-12-11", time="", starts_at="2026-12-11T23:59:00-05:00"),
                          meeting(date="2026-12-11", time="5:00 PM"), meeting(status="in session window"))
        rows = calendar.choose_snapshot(current, now=NOW)["meetings"]
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]["date"], rows[0]["starts_at"], rows[0]["time_precision"]), ("2026-12-11", "", "date"))

    def test_malformed_timestamp_time_or_source_link_cannot_replace_good_snapshot(self):
        previous = calendar.choose_snapshot(payload(meeting(), updated_at=PRIOR), now=NOW)
        hostile = ["https://user@fortlauderdale.legistar.com/MeetingDetail.aspx?ID=8",
                   "https://fortlauderdale.legistar.com:444/MeetingDetail.aspx?ID=8",
                   "https://fortlauderdale.legistar.com/other/MeetingDetail.aspx?ID=8",
                   "https://fortlauderdale.legistar.com/MeetingDetail.aspx?ID=x",
                   "https://fortlauderdale.legistar.com.evil.example/MeetingDetail.aspx?ID=8"]
        changes = [{"details_url": url} for url in hostile]
        changes += [{"time": "definitely soon"}, {"verified_at": "not-a-clock"},
                    {"verified_at": (NOW + timedelta(hours=1)).isoformat()},
                    {"starts_at": "2026-12-15T17:30:00-05:00"}]
        for invalid in changes:
            with self.subTest(invalid=invalid):
                self.assertEqual(calendar.choose_snapshot(payload(meeting(**invalid)), previous, now=NOW), previous)

    def test_other_editorial_sources_do_not_claim_an_official_listing(self):
        other = meeting(source="Source-cited editorial calendar", details_url="https://example.org/event")
        self.assertEqual(calendar.normalized(payload(other), now=NOW), [])
        self.assertEqual(calendar.normalized(payload(other, official_watched_count=0), now=NOW), [])
        self.assertIsNone(calendar.normalized(payload(other, official_watched_count=1), now=NOW))
        self.assertIsNone(calendar.normalized(payload(other, official_watched_count=False), now=NOW))


@unittest.skipUnless(importlib.util.find_spec("bs4") and importlib.util.find_spec("cryptography"),
                     "Calendar transport tests use the release client's dependencies")
class PublicationCalendarTransportTests(unittest.TestCase):
    def test_interrupted_or_partial_fetch_retains_the_prior_verified_snapshot(self):
        with patch.object(sys, "path", [str(ROOT / "publication-client"), *sys.path]):
            import client

        previous = payload(meeting(), updated_at=PRIOR)
        expected = calendar.choose_snapshot(previous, now=NOW)

        def select(current, prior):
            return calendar.choose_snapshot(current, prior, now=NOW)

        body = json.dumps(payload()).encode()
        for status, length, failure in ((200, len(body), None), (200, len(body) + 8, None),
                                        (206, len(body), None), (200, None, IncompleteRead(b"{"))):
            with self.subTest(status=status, length=length, failure=failure):
                response = io.BytesIO(body)
                response.status = status
                response.headers = {} if length is None else {"Content-Length": str(length)}
                with patch.object(client.urllib.request, "build_opener") as opener, \
                     patch.object(client, "choose_snapshot", side_effect=select):
                    opener.return_value.open.return_value = response
                    if failure:
                        response.read = Mock(side_effect=failure)
                    actual = client.fetch_meeting_snapshot(previous)
                    fully_received = status == 200 and length == len(body) and failure is None
                    self.assertEqual(actual, calendar.choose_snapshot(payload(), now=NOW) if fully_received else expected)


class ReaderCalendarTests(unittest.TestCase):
    def setUp(self):
        try:
            from bs4 import BeautifulSoup
        except ImportError:
            self.skipTest("Rendered Pages tests require the publication client's Beautiful Soup dependency")
        self.parse = lambda p: BeautifulSoup(p.read_text(), "html.parser")
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        (self.root / "meetings").mkdir()
        for name in ("index.html", "meetings/index.html"):
            (self.root / name).write_bytes((ROOT / name).read_bytes())

    def test_intro_uses_verified_source_time_for_positive_and_empty_windows(self):
        for source in (payload(meeting()), payload()):
            with self.subTest(positive=bool(source["meetings"])):
                calendar.refresh_meetings(self.root, source, now=NOW)
                note = self.parse(self.root / "meetings/index.html").select_one("[data-calendar-verification]")
                self.assertEqual(note.time["datetime"], NOW.isoformat())
                self.assertEqual(note.get_text(), "Calendar last verified Dec 11, 2026 at 7:15 PM ET. All meeting times are Eastern.")

    def test_fallback_keeps_original_receipt_and_unavailable_has_no_timestamp(self):
        page = self.root / "meetings/index.html"
        partial = payload(partial=True)
        previous = calendar.choose_snapshot(payload(meeting(), updated_at=PRIOR), now=NOW)
        fallback = calendar.choose_snapshot(partial, previous, now=NOW)
        calendar.refresh_meetings(self.root, fallback, now=NOW)
        note = self.parse(page).select_one("[data-calendar-verification]")
        self.assertEqual(note.time["datetime"], PRIOR)
        self.assertIn("6:15 PM ET", note.get_text())
        legacy = {"partial": False, "meetings": [meeting()]}
        calendar.refresh_meetings(self.root, legacy, now=NOW)
        note = self.parse(page).select_one("[data-calendar-verification]")
        self.assertIn("Most recent listing verified", note.get_text())
        self.assertEqual(note.time["datetime"], PRIOR)
        for failed in (None, partial, payload(updated_at=(NOW - timedelta(hours=37)).isoformat())):
            calendar.refresh_meetings(self.root, failed, now=NOW)
            note = self.parse(page).select_one("[data-calendar-verification]")
            self.assertIsNone(note.time)
            self.assertEqual(note.get_text(), "Current calendar verification is unavailable. All meeting times are Eastern.")

    def test_unknown_hides_expired_shell_rows_without_javascript(self):
        calendar.refresh_meetings(self.root, None, now=NOW)
        for name, selector, empty in (("index.html", '[data-ribbon-lane="meetings"] [data-ribbon-item]', "[data-ribbon-empty]"),
                                      ("meetings/index.html", "[data-calendar-item]", "[data-calendar-empty]")):
            doc = self.parse(self.root / name)
            self.assertFalse(doc.select(selector))
            self.assertFalse(doc.select_one(empty).has_attr("hidden"))

    def test_visible_first_scheduled_row_and_editorial_survive_complete_empty(self):
        current = payload(meeting(title="Cancelled workshop"), meeting(title="<Council & planning>"))
        calendar.refresh_meetings(self.root, current, now=NOW)
        for name, stage_sel, selector, empty in (
                ("index.html", '[data-ribbon-lane="meetings"] .ribbon-stage', "data-ribbon-item", "[data-ribbon-empty]"),
                ("meetings/index.html", "[data-meeting-list]", "data-calendar-item", "[data-calendar-empty]")):
            page = self.root / name
            doc = self.parse(page)
            stage = doc.select_one(stage_sel)
            rows = stage.select(f"[{selector}]")
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0].a.get_text(), "<Council & planning>")
            self.assertEqual(rows[0].a["href"], URL)
            self.assertFalse(rows[0].has_attr("hidden"))
            self.assertTrue(stage.select_one(empty).has_attr("hidden"))
            extra = doc.new_tag("article", attrs={selector: "", "data-status": "scheduled", "data-verified-at": PRIOR,
                                                   "data-starts-at": "2026-12-15T11:30:00-05:00"})
            extra.string = "Separate editorial listing"
            stage.append(extra)
            page.write_text(str(doc))
        calendar.refresh_meetings(self.root, payload(), now=NOW)
        for name in ("index.html", "meetings/index.html"):
            doc = self.parse(self.root / name)
            self.assertFalse(doc.select("[data-official-meeting]"))
            self.assertIn("Separate editorial listing", doc.get_text())
            editor = doc.find(string="Separate editorial listing").parent
            self.assertFalse(editor.has_attr("hidden"))
            self.assertEqual(editor["data-verified-at"], PRIOR)

    def test_empty_view_distinguishes_completed_source_check(self):
        calendar.refresh_meetings(self.root, payload(), now=NOW)
        for name, selector in (("index.html", '[data-ribbon-lane="meetings"] [data-ribbon-empty]'),
                               ("meetings/index.html", "[data-calendar-empty]")):
            empty = self.parse(self.root / name).select_one(selector)
            self.assertFalse(empty.has_attr("hidden"))
            self.assertIn("Dec 11, 7:15 PM ET", empty.get_text())
            self.assertIn("city boards we track on Legistar", empty.get_text())
            self.assertIsNotNone(empty.select_one("a[href]"))
