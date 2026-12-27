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
    OLD = {'built': '2026-08-01', 'collected': '2026-07-31T22:00:00', 'digest': 'x'}

    def run_at(self, hour, minute=2, state=OLD, marker='2026-08-01T22:00:03', build=None):
        now = datetime(2026, 8, 2, hour + 4, minute, tzinfo=timezone.utc)
        with tempfile.TemporaryDirectory() as work, mock.patch.object(D, 'read', return_value=[{'updated_at': marker}]) as read, \
                mock.patch.object(D, 'build', **(build or {'return_value': {'built': '2026-08-02', 'collected': '2026-08-01T22:00:01', 'n': 1}})) as made:
            result = D.refresh(ROOT, state, work, now)
            return result, read.call_count, made.call_count, (Path(work) / 'research.json').is_file()

    def test_rebuilds_once_when_the_source_moved(self):
        (state, changed), _, made, wrote = self.run_at(7)
        self.assertEqual((state['built'], changed, made, wrote), ('2026-08-02', True, 1, True))
        self.assertEqual(self.run_at(8, state=state)[1:], (0, 0, False))

    def test_waits_for_morning_the_top_of_the_hour_and_new_records(self):
        self.assertEqual(self.run_at(3)[1:3], (0, 0))
        self.assertEqual(self.run_at(9, minute=25)[1:3], (0, 0))
        self.assertEqual(self.run_at(9, marker=self.OLD['collected'])[1:3], (1, 0))

    def test_a_failed_source_keeps_the_published_file(self):
        (state, changed), _, _, wrote = self.run_at(7, build={'side_effect': OSError('down')})
        self.assertEqual((state, changed, wrote), (self.OLD, False, False))


if __name__ == '__main__':
    unittest.main()
