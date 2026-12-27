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

        self.hand = self.root / "city_calendar.json"
        self.checks()

    def checks(self, *rows, checked=None, days=45):
        """A hand-checked calendar for this test."""
        listing = dict(title="Historic Preservation Board", date="2027-01-04", time="5:00 PM", location="",
                       url="https://www.fortlauderdale.gov/HPB")
        self.hand.write_text(json.dumps(dict(checked_at=checked or PRIOR, valid_days=days,
                                             meetings=[{**listing, **r} for r in rows])))

    def publish(self, source, now=NOW):
        calendar.refresh_meetings(self.root, source, now=now, calendar=self.hand)
        return [self.parse(self.root / name) for name in ("index.html", "meetings/index.html")]

    @staticmethod
    def titles(doc):
        """Each board's own name. The place in front of it is checked separately."""
        return [row.h3.get_text().removeprefix(row.h3.mark.get_text() + " ") for row in doc.select("[data-meeting-list] [data-calendar-item]")]

    def test_feed_row_without_an_agenda_is_never_published(self):
        # The city's data service kept listing meetings whose public pages were removed.
        for doc in self.publish(payload(meeting(title="Planning and Zoning Board", date="2026-12-26", time="6:00 PM"))):
            self.assertEqual(self.titles(doc), [])
            self.assertFalse(doc.select_one("[data-calendar-empty]").has_attr("hidden"))

    def test_the_december_26_records_stay_off_the_site_after_every_refresh(self):
        rows = json.loads((ROOT / "tests/fixtures/legistar-2026-12-26.json").read_text())
        when = datetime(2026, 12, 26, 15, tzinfo=timezone.utc)
        feed = [meeting(title=r["EventBodyName"], date=r["EventDate"][:10], time=r["EventTime"], details_url=r["EventInSiteURL"],
                        verified_at=when.isoformat()) for r in rows if r["EventDate"][:10] >= "2026-12-26"]
        source = payload(*feed, updated_at=when.isoformat())
        self.checks(dict(title="City Commission joint workshop with Invest Fort Lauderdale", date="2027-01-19", time="11:30 AM"),
                    checked=when.isoformat())
        for hours in (0, 1, 2):  # The site rebuilds on a schedule with whatever the feed says.
            for doc in self.publish(calendar.choose_snapshot(source, source, now=when + timedelta(hours=hours)), now=when + timedelta(hours=hours)):
                self.assertEqual(self.titles(doc), ["City Commission joint workshop with Invest Fort Lauderdale"])
                for event in ("LEGID=2287", "LEGID=2293", "LEGID=2294"):
                    self.assertNotIn(event, str(doc))
            self.assertNotIn("2026-12-26", " ".join(m["date"] for m in json.loads((self.root / "meetings/calendar.json").read_text())["meetings"]))

    def test_feed_row_with_a_posted_agenda_is_published_once(self):
        row = meeting(title="<Council & planning>", agenda_available=True)
        for doc in self.publish(payload(row, dict(row), meeting(title="Cancelled workshop", agenda_available=True))):
            self.assertEqual(self.titles(doc), ["<Council & planning>"])
            item = doc.select_one("[data-calendar-item]")
            self.assertEqual(item.h3.a["href"], URL)
            self.assertEqual(item.time["datetime"], "2026-12-15T13:30:00-05:00")
            self.assertEqual(item.time.get_text(), "Tuesday, Dec. 15, 1:30 p.m. ET")
            self.assertTrue(doc.select_one("[data-calendar-empty]").has_attr("hidden"))

    def test_same_meeting_from_both_sources_is_one_listing(self):
        self.checks(dict(title="City Commission", date="2026-12-15", time="1:30 PM"),
                    dict(title="Budget Advisory Board", date="2026-12-15", time="1:30 PM"))
        source = payload(meeting(title="City Commission Regular Meeting", agenda_available=True))
        for doc in self.publish(source):
            self.assertEqual(self.titles(doc), ["Budget Advisory Board", "City Commission"])
            linked = [row.h3.get_text() for row in doc.select("[data-calendar-item]") if "Inside the agenda" in row.get_text()]
            self.assertEqual(linked, ["Fort Lauderdale City Commission"], "another board at the same hour must not get this agenda")

    def test_city_cancellation_removes_only_the_matching_listing(self):
        self.checks(dict(title="City Commission", date="2026-12-15", time="1:30 PM"),
                    dict(title="Budget Advisory Board", date="2026-12-15", time="1:30 PM"))
        for doc in self.publish(payload(meeting(status="cancelled"))):
            self.assertEqual(self.titles(doc), ["Budget Advisory Board"])

    def test_past_meetings_and_expired_checks_publish_nothing(self):
        self.checks(dict(date="2026-12-11", time="5:00 PM"), dict(date="2026-12-10", time=""), dict())
        for doc in self.publish(None):
            self.assertEqual(self.titles(doc), ["Historic Preservation Board"])
        for doc in self.publish(None, now=NOW + timedelta(days=46)):
            self.assertEqual(self.titles(doc), [])
        self.checks(dict(date="2027-06-01"))
        for doc in self.publish(None, now=NOW + timedelta(days=46)):
            self.assertEqual(self.titles(doc), [], "a check older than its window is not evidence")

    def test_a_missing_time_is_stated_and_never_guessed(self):
        self.checks(dict(title="Development Review Committee", date="2027-01-12", time=""))
        for doc in self.publish(None):
            item = doc.select_one("[data-calendar-item]")
            self.assertEqual(item["data-starts-at"], "")
            self.assertEqual(item["data-time-precision"], "date")
            self.assertEqual(item.time.get_text(), "Tuesday, Jan. 12. The city has not listed a time.")

    def test_hand_checked_file_is_refused_when_it_is_wrong(self):
        for rows, options in (([{}, {}], {}), ([dict(url="https://example.org/board")], {}), ([dict(title=" ")], {}),
                              ([{}], dict(days=90)), ([{}], dict(checked=(NOW + timedelta(days=1)).isoformat()))):
            with self.subTest(rows=rows, options=options), self.assertRaises(ValueError):
                self.checks(*rows, **options)
                self.publish(None)

    def test_the_published_calendar_file_matches_the_page(self):
        self.checks(dict(), dict(title="City Commission", date="2027-01-05", time="6:00 PM"))
        _, doc = self.publish(None)
        listed = json.loads((self.root / "meetings/calendar.json").read_text())
        self.assertEqual([m["title"] for m in listed["meetings"]], self.titles(doc))
        note = doc.select_one("[data-calendar-verification]")
        self.assertEqual(note.time["datetime"], PRIOR)
        self.assertIn("Dec. 11, 2026", note.get_text())

    def test_every_listing_names_its_government(self):
        plantation = dict(government="Plantation", title="City Council", date="2027-01-13", time="6:00 PM", url="https://content.govdelivery.com/accounts/FLPLANTATION/bulletins/1")
        self.checks(dict(), plantation)
        for doc in self.publish(payload(meeting(title="Budget Advisory Board", agenda_available=True))):
            places = [row.h3.mark.get_text() for row in doc.select("[data-calendar-item]")]
            self.assertEqual(places, ["Fort Lauderdale", "Fort Lauderdale", "Plantation"])

    def test_a_city_feed_never_touches_another_government(self):
        # Two commissions can meet at the same hour. Fort Lauderdale's notice is about Fort Lauderdale.
        self.checks(dict(government="Pompano Beach", title="City Commission", date="2026-12-15", time="1:30 PM", url="https://pompanobeachfl.gov/pages/meetings"))
        for doc in self.publish(payload(meeting(status="cancelled"))):
            self.assertEqual(self.titles(doc), ["City Commission"])
        for doc in self.publish(payload(meeting(agenda_available=True))):
            agendas = {row.h3.mark.get_text(): "Inside the agenda" in row.get_text() for row in doc.select("[data-calendar-item]")}
            self.assertEqual(agendas, {"Fort Lauderdale": True, "Pompano Beach": False})

    def test_live_video_and_agendas_come_only_from_the_government_itself(self):
        watch, agenda = "https://www.youtube.com/CityofFortLauderdale", "https://fortlauderdale.legistar.com/View.ashx?ID=1"
        self.checks(dict(watch=watch, agenda=agenda), dict(title="City Commission", date="2027-01-05", time="6:00 PM"))
        for doc in self.publish(None):
            first, second = doc.select("[data-calendar-item]")
            self.assertEqual([(a.get_text(), a["href"]) for a in first.select(".meet-actions a")], [("Watch live", watch), ("Inside the agenda", agenda)])
            self.assertIsNone(second.select_one(".meet-actions"), "no button without a real link")
        for bad in (dict(watch="https://www.youtube.com/someone-else"), dict(agenda="https://example.org/agenda.pdf"), dict(government="Plantation")):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.checks(bad)
                self.publish(None)

    def test_a_streamed_meeting_stays_up_while_it_runs(self):
        for watch, kept in (("https://www.youtube.com/CityofFortLauderdale", True), ("", False)):
            self.checks(dict(date="2026-12-15", time="6:00 PM", watch=watch))
            start = datetime(2026, 12, 15, 23, tzinfo=timezone.utc)
            for after, listed in ((timedelta(hours=1), kept), (timedelta(hours=4, minutes=1), False)):
                for doc in self.publish(None, now=start + after):
                    self.assertEqual(bool(self.titles(doc)), listed)

    def test_the_release_calendar_is_valid_today(self):
        for row in calendar.reviewed():
            self.assertTrue(calendar.owned(row["government"], row["details_url"]))
            self.assertGreaterEqual(row["date"], datetime.now(calendar.ZONE).date().isoformat())
