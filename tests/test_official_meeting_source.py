"""Verify the public calendar contract using synthetic source responses."""
import io
import json
import unittest
from datetime import datetime, timezone
from http.client import IncompleteRead
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import server


NOW = datetime(2026, 12, 12, 0, 15, tzinfo=timezone.utc)
DETAIL = "https://fortlauderdale.legistar.com/MeetingDetail.aspx?From=RSS&LEGID=6042&GID=125"


class FrozenDateTime(datetime):
    @classmethod
    def now(cls, tz=None):
        return NOW.astimezone(tz)


def meeting(**changes):
    event = dict(EventId=6042, EventBodyName="City Commission Conference Meeting",
                 EventInSiteURL=DETAIL, EventDate="2026-12-15T00:00:00",
                 EventTime="1:30 PM", EventLocation="City Hall",
                 EventAgendaFile="https://fortlauderdale.legistar.com/View.ashx?M=A&ID=1234")
    event.update(changes)
    return event


class Response(io.BytesIO):
    def __init__(self, body, url, *, status=200, length=None, read_error=None):
        super().__init__(body)
        self.url = url
        self.status = status
        self.headers = {} if length is None else {"Content-Length": str(length)}
        self.read_error = read_error

    def read(self, limit):
        if self.read_error:
            raise self.read_error
        return super().read(limit)

    def geturl(self):
        return self.url


class OfficialMeetingSourceTests(unittest.TestCase):
    def read(self, events, *, html=b"", redirect=False, api_options=None, html_options=None, drc_dates=()):
        calls = []

        def open_fixture(request, timeout):
            url = request.full_url
            calls.append(url)
            if url == server.LEGISTAR_CALENDAR_URL:
                return Response(html, url, **(html_options or {}))
            parts = urlsplit(url)
            self.assertEqual((parts.scheme, parts.netloc, parts.path),
                             ("https", "webapi.legistar.com", "/v1/fortlauderdale/events"))
            query = parse_qs(parts.query)
            self.assertIn("2026-12-11T00:00:00", query["$filter"][0])
            self.assertIn("2027-01-10T23:59:59", query["$filter"][0])
            self.assertEqual(query["$top"], ["100"])
            self.assertGreater(timeout, 0)
            body = events if isinstance(events, bytes) else json.dumps(events).encode()
            return Response(body, "https://example.invalid/calendar" if redirect else url, **(api_options or {}))

        with patch.object(server, "datetime", FrozenDateTime), \
             patch.object(server, "_meeting_cache", {"at": 0.0, "payload": None}), \
             patch.object(server, "DRC_DATES_2026", drc_dates), \
             patch.object(server, "INDUSTRY_EVENTS_2026", ()), \
             patch.object(server.urllib.request, "urlopen", side_effect=open_fixture):
            result = server.meeting_payload()
        return result, calls

    def test_current_window_preserves_eastern_start_and_official_identity(self):
        result, calls = self.read([meeting(), meeting(EventBodyName="Unwatched board")])
        self.assertEqual(len(calls), 1)
        self.assertEqual((result["official_calendar_complete"], result["partial"]), (True, False))
        row, = result["meetings"]
        self.assertEqual(row["starts_at"], "2026-12-15T13:30:00-05:00")
        self.assertEqual(row["date"], "2026-12-15")
        self.assertEqual(row["details_url"], DETAIL)
        self.assertTrue(row["agenda_available"])
        self.assertEqual(row["verified_at"], result["updated_at"])

    def test_verified_empty_response_does_not_need_html(self):
        result, calls = self.read([])
        self.assertEqual(len(calls), 1)
        self.assertEqual((result["meetings"], result["partial"], result["official_calendar_complete"]),
                         ([], False, True))

    def test_complete_calendar_keeps_events_past_the_legacy_display_limit(self):
        events = [meeting(EventId=i, EventInSiteURL=DETAIL.replace("6042", str(i))) for i in range(7000, 7025)]
        result, _ = self.read(events)
        self.assertTrue(result["official_calendar_complete"])
        self.assertEqual({row["details_url"] for row in result["meetings"]},
                         {event["EventInSiteURL"] for event in events})

    def test_official_count_excludes_separate_editorial_schedules(self):
        for events, expected in (([], 0), ([meeting()], 1), (b"invalid json", None)):
            with self.subTest(expected=expected):
                result, _ = self.read(events, drc_dates=("2026-12-15",))
                self.assertEqual(result["official_watched_count"], expected)
                self.assertTrue(any(row["source"] == "City published 2026 DRC schedule" for row in result["meetings"]))

    def test_invalid_incomplete_and_ambiguous_sources_stay_unavailable(self):
        inputs = (b'{"incomplete":', {"events": []}, [meeting(EventDate="yesterday")],
                  [meeting(), meeting()], [meeting(EventInSiteURL=DETAIL + "&ID=999")],
                  [meeting(EventId=6010)], [meeting()] * 100)
        for value in inputs:
            with self.subTest(value=str(value)[:70]):
                result, calls = self.read(value)
                self.assertEqual(len(calls), 2)
                self.assertEqual((result["meetings"], result["partial"], result["official_calendar_complete"]),
                                 ([], True, False))

    def test_redirected_json_cannot_confirm_empty_calendar(self):
        result, calls = self.read([], redirect=True)
        self.assertEqual(len(calls), 2)
        self.assertTrue(result["partial"])
        self.assertFalse(result["official_calendar_complete"])

    def test_truncated_transfers_do_not_confirm_empty_or_crash_fallback(self):
        for bad_transport in ({"read_error": IncompleteRead(b"[")}, {"length": 12}, {"status": 206}):
            with self.subTest(transport=bad_transport):
                result, calls = self.read([], api_options=bad_transport,
                                          html_options={"read_error": IncompleteRead(b"<table")})
                self.assertEqual(len(calls), 2)
                self.assertEqual((result["meetings"], result["partial"], result["official_calendar_complete"]),
                                 ([], True, False))

    def test_cancelled_and_postponed_events_are_excluded(self):
        for key, value in (("EventLocation", "CANCELED"), ("EventComment", "Postponed"),
                           ("EventAgendaStatusName", "Cancelled")):
            with self.subTest(key=key):
                result, _ = self.read([meeting(**{key: value})])
                self.assertEqual(result["meetings"], [])
                self.assertFalse(result["partial"])

    def test_unknown_time_stays_date_only_and_foreign_agenda_is_omitted(self):
        result, _ = self.read([meeting(EventTime="TBD", EventAgendaFile="https://example.invalid/event.pdf")])
        row, = result["meetings"]
        self.assertEqual((row["time"], row["time_precision"], row["starts_at"]), ("", "date", None))
        self.assertEqual(row["agenda_url"], DETAIL)
        self.assertFalse(row["agenda_available"])

    def test_verified_html_rows_remain_partial_after_api_failure(self):
        html = ('<table><tr class="rgRow"><td>City Commission</td><td>12/15/2026</td>'
                '<td></td><td>1:30 PM</td><td>City Hall</td>'
                '<td><a id="hypMeetingDetail" href="' + DETAIL + '">Details</a></td><td></td></tr></table>')
        result, calls = self.read(b"invalid JSON", html=html.encode())
        self.assertEqual(len(calls), 2)
        self.assertTrue(result["partial"])
        self.assertFalse(result["official_calendar_complete"])
        row, = result["meetings"]
        self.assertEqual(row["details_url"], DETAIL)
        self.assertEqual(row["date"], "2026-12-15")
