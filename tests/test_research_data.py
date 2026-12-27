"""The daily research file: one count per application, honest dates, and yesterday's file when the source fails."""
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'publication-client'))
import research_data as D

ROOT = Path(__file__).resolve().parents[1]
NOW = datetime(2026, 8, 2, 14, tzinfo=timezone.utc)


def row(number, day, kind='Demolition Permit', address='1 SE 1 ST,  33301', lat=26.119, lon=-80.131, seen='2026-08-01T22:00:00'):
    return dict(permit_number=number, applied_date=day, permit_type=kind, address=address, lat=lat, lon=lon, first_seen_at=seen)


def filler():
    # Ordinary weekday volume, so the emptiness check has something to look at.
    out = []
    for i in range(93):
        day = (D.START + timedelta(i)).isoformat()
        out += [row(f'BLD-FEN-26{day[5:7]}{i:02d}{n:02d}', day, 'Fence Permit', None, None, None) for n in range(20)]
    return out


class Compile(unittest.TestCase):
    def setUp(self):
        self.areas = D.boundaries(ROOT)

    def build(self, *rows):
        return D.compile_records([*filler(), *rows], self.areas, NOW)

    def test_temporary_and_final_numbers_are_one_application(self):
        data = self.build(row('BLD-GEN-26070390', '2026-07-20'), row('BLD-RDEM-26070390', '2026-07-20'), row('BLD-RDEM-26070391', '2026-07-21', address='1 SE 1 ST #4'))
        got = D.tally(data, 'demo', D.date(2026, 7, 1), D.date(2026, 7, 31))
        self.assertEqual((got['applications'], got['addresses']), (2, 1))

    def test_last_day_is_the_one_before_the_last_collection(self):
        data = self.build(row('BLD-RDEM-26080001', '2026-08-01'))
        self.assertEqual(data['through'], '2026-07-31')
        self.assertEqual(D.tally(data, 'demo', D.START, D.date(2026, 7, 31))['applications'], 0)
        self.assertEqual(len(data['filings']), 92)

    def test_filings_without_a_location_count_but_are_not_mapped(self):
        data = self.build(row('BLD-RDEM-26070001', '2026-07-31', lat=None, lon=None, address=None))
        self.assertEqual((data['filings'][-1], data['mapped'][-1]), (21, 0))
        self.assertEqual(D.tally(data, 'demo', D.START, D.date(2026, 7, 31)), {'applications': 1, 'addresses': 0, 'areas': {}})

    def test_missing_city_numbers_become_a_dated_gap(self):
        walk = [row(f'BLD-ROOF-WT-2607{n:04d}', f'2026-07-{d:02d}', 'Walk-Thru - Re-Roof') for n, d in [(1, 1), (2, 2), (3, 3), (20, 14), (21, 15)]]
        data = self.build(*walk)
        self.assertEqual(data['gaps']['roof'], [['2026-07-03', '2026-07-14']])
        self.assertEqual(D.compare(data, 'roof', D.date(2026, 7, 18), D.date(2026, 7, 31))['reason'], 'gap')
        self.assertIsNone(D.compare(data, 'demo', D.date(2026, 7, 18), D.date(2026, 7, 31))['reason'])
        self.assertEqual(D.compare(data, 'demo', D.date(2026, 5, 10), D.date(2026, 7, 31))['reason'], 'early')

    def test_nothing_that_identifies_a_property_is_published(self):
        text = json.dumps({**self.build(row('BLD-RDEM-26070001', '2026-07-20')), 'areas': []})
        for private in ('SE 1', '33301', 'BLD-', '26.119'):
            self.assertNotIn(private, text)

    def test_an_empty_week_is_refused(self):
        rows = [r for r in filler() if r['applied_date'] < '2026-07-20'] + [row('BLD-RDEM-26080001', '2026-08-01')]
        with self.assertRaises(ValueError):
            D.compile_records(rows, self.areas, NOW)


class Refresh(unittest.TestCase):
    OLD = {'built': '2026-08-01T05:10', 'collected': '2026-08-01T22:00:00', 'digest': 'x'}

    def due(self, day, hour, minute=0, seen='2026-08-01T22:00:00', state=OLD):
        return D.due(state, seen, datetime(2026, 8, day, hour, minute, tzinfo=D.ZONE))

    def test_every_morning_after_five_and_whenever_records_land(self):
        self.assertEqual(self.due(2, 4, 59), '')
        self.assertEqual(self.due(2, 5), 'morning rebuild')
        self.assertEqual(self.due(2, 11, 37), 'morning rebuild')  # A late start still counts.
        self.assertEqual(self.due(2, 5, 30, state={**self.OLD, 'built': '2026-08-02T05:01'}), '')
        self.assertEqual(self.due(2, 1, 12, seen='2026-08-01T22:11:56'), 'new records')
        self.assertEqual(self.due(2, 14, 47, seen='2026-08-02T08:03:00', state={**self.OLD, 'built': '2026-08-02T05:01'}), 'new records')

    def test_never_reads_while_the_nightly_report_is_loading(self):
        for hour, minute in ((21, 50), (22, 12), (23, 14)):
            self.assertEqual(self.due(2, hour, minute, seen='2026-08-02T22:11:56'), '')
        self.assertEqual(self.due(2, 23, 15, seen='2026-08-02T22:11:56'), 'new records')

    def test_next_refresh_follows_eastern_time_through_a_clock_change(self):
        self.assertEqual(D.upcoming(datetime(2026, 11, 1, 5, 30, tzinfo=timezone.utc)), '2026-11-01T05:00')
        self.assertEqual(D.upcoming(datetime(2026, 11, 1, 10, 30, tzinfo=timezone.utc)), '2026-11-01T23:15')
        self.assertEqual(D.upcoming(datetime(2026, 11, 2, 4, 30, tzinfo=timezone.utc)), '2026-11-02T05:00')


class ImpactFinding(unittest.TestCase):
    """The impact finding follows the same two rules as the rest of Research: one application once, one building once."""

    def test_the_published_figures(self):
        impact = json.loads((Path(D.__file__).with_name('held_findings.json')).read_text())['impact']
        self.assertEqual((impact['applications'], impact['described'], impact['mention'], impact['addresses']), (333, 287, 208, 155))
        self.assertGreaterEqual(impact['mention'], impact['addresses'])

    def test_a_correction_ships_with_the_page_and_a_newer_count_stays(self):
        old = {'fixed': {'impact': {'from': '2026-09-14', 'through': '2026-12-12', 'applications': 370, 'described': 308, 'mention': 224, 'addresses': 190}}}
        self.assertEqual(D.settle(old)['fixed']['impact']['addresses'], 155)
        newer = {'fixed': {'impact': {'through': '2027-01-31', 'addresses': 170, 'areas': {}}}}
        self.assertEqual(D.settle(newer)['fixed']['impact']['addresses'], 170)

    def test_units_and_two_numbers_do_not_add_to_the_count(self):
        self.assertEqual(D.street('2000 S OCEAN DR #1404'), D.street('2000 S Ocean Dr UNIT 902, 33316'))
        self.assertEqual(D.identity('BLD-GEN-26100182'), D.identity('BLD-WIN-26100182'))


if __name__ == '__main__':
    unittest.main()
