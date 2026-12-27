"""The six things that happen to a daily data site, run through the code that builds the real pages."""
import copy
import importlib.util
import json
import re
import shutil
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

if not (importlib.util.find_spec('bs4') and importlib.util.find_spec('cryptography')):
    raise unittest.SkipTest('The release job runs these with the publisher’s own dependencies')
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'publication-client'))
import client
import findings as F
import refresh_health as H
import research_data as D
import research_edition
import snapshots

PLACES = {'Victoria Park': (26.1290, -80.1290), 'Coral Ridge': (26.1560, -80.1120), 'Rio Vista': (26.1075, -80.1330)}
TODAY = date(2026, 9, 2)  # A Wednesday. Collected Tuesday night, so Monday is the last full day.


def row(number, day, kind='Fence Permit', address=None, place=None, seen=None):
    lat, lon = PLACES.get(place, (None, None))
    return dict(permit_number=number, applied_date=day.isoformat(), permit_type=kind, address=address, lat=lat, lon=lon, first_seen_at=(seen or day).isoformat() + 'T22:10:00')


def volume(last, usual=60, low=None):
    out = []
    for i in range((last - D.START).days + 1):
        day = D.START + timedelta(i)
        n = 4 if day.weekday() > 4 else (low or {}).get(day, usual)
        out += [row(f'BLD-FEN-{day:%y%m}{i % 100:02d}{k:02d}', day) for k in range(n)]
    return out


def builds(place, n, last, start=1, kind='New Construction Permit', letters='RNC'):
    return [row(f'BLD-{letters}-2608{start + i:04d}', last - timedelta(10 + i % 40), kind, f'{start + i} {place.upper()} ST', place) for i in range(n)]


def collect(rows, today=TODAY):
    """What the site would publish at 5:05 that morning."""
    now = datetime(today.year, today.month, today.day, 5, 5, tzinfo=D.ZONE)
    data = D.compile_records(rows, AREAS, now)
    data['fixed'] = D.fixed(None, today)
    return data, D.records(rows, data, AREAS, []), now


AREAS = D.boundaries(ROOT)


class Site:
    """Every page part that carries a number, made in a temporary copy of the site."""

    def __init__(self, data, single, now):
        self.dir = tempfile.TemporaryDirectory()
        root = Path(self.dir.name)
        assets = root / 'assets/site-20261129'
        (assets / 'places').mkdir(parents=True)
        for name in ('atlas-20261212.json', 'broward.svg', 'ftl-neighborhoods.geojson', 'riverland-parcel.json', 'places/sw-29-lots.jpg'):
            shutil.copyfile(ROOT / 'assets/site-20261129' / name, assets / name)
        (root / D.FILE).write_text(json.dumps(data))
        (root / D.RECORD_FILE).write_text(json.dumps(single))
        self.findings = client.install_findings(root, now)
        self.found = F.index(self.findings)
        home = BeautifulSoup((ROOT / 'index.html').read_text(), 'html.parser')
        snapshots.install(root, home, {})
        page = BeautifulSoup((ROOT / 'publication-client/research.html').read_text(), 'html.parser')
        research_edition.fill(page, root)
        say = lambda doc, q: ' '.join(doc.select_one(q).get_text(' ', strip=True).split()) if doc.select_one(q) else None
        self.preview = say(home, '[data-snapshot=neighborhoods]')
        self.heat = say(home, '[data-snapshot=heat]')
        self.week = home.select_one('[data-week-map]')['data-through']
        self.market = say(home, '[data-activity] h2')
        self.headline = say(page, '#ra-finding')
        self.dates = say(page, '#ra-dates')
        self.change = say(page, '#ra-change')
        self.timelines = say(page, '#ra-sequence')
        self.page = page
        self.map = (root / snapshots.OUT / 'neighborhoods.svg').read_text()
        self.shapes = snapshots.shapes(root)
        self.dir.cleanup()

    def highlighted(self):
        paths = re.findall(r'<path d="([^"]+)" fill="none" stroke="#ffcf70"', self.map)
        return sorted(D.short(k) for k, v in self.shapes.items() if v in paths)


class SixScenarios(unittest.TestCase):
    def setUp(self):
        self.last = TODAY - timedelta(1)
        self.rows = volume(self.last) + builds('Victoria Park', 9, self.last) + builds('Coral Ridge', 6, self.last, 100)
        self.data, self.single, self.now = collect(self.rows)
        self.site = Site(self.data, self.single, self.now)

    def test_1_a_new_leading_neighborhood_changes_everything_that_names_one(self):
        before = self.site
        for text in (before.preview, before.headline):
            self.assertEqual(text, 'Victoria Park had the most addresses with new construction applications: 9, June 3 – Aug. 31, 2026.')
        self.assertEqual(before.highlighted(), ['Victoria Park'])
        after = Site(*collect(self.rows + builds('Coral Ridge', 5, self.last, 200)))
        for text in (after.preview, after.headline, after.found['applications.build.90']['headline']):
            self.assertEqual(text, 'Coral Ridge had the most addresses with new construction applications: 11, June 3 – Aug. 31, 2026.')
        self.assertEqual(after.highlighted(), ['Coral Ridge'])
        self.assertEqual([r['name'] for r in after.found['applications.build.90']['ranking'][:2]], ['Coral Ridge', 'Victoria Park'])
        self.assertIn('Citywide applications: 20.', after.change)
        tie = Site(*collect(self.rows + builds('Coral Ridge', 3, self.last, 200)))
        self.assertIn('Coral Ridge and Victoria Park tied for the most', tie.preview)
        self.assertEqual(tie.highlighted(), ['Coral Ridge', 'Victoria Park'])

    def test_2_a_new_day_moves_every_period_together(self):
        tomorrow = TODAY + timedelta(1)
        rows = volume(TODAY) + builds('Victoria Park', 9, self.last) + builds('Coral Ridge', 6, self.last, 100)
        after = Site(*collect(rows, tomorrow))
        self.assertEqual((self.site.week, after.week), ('2026-08-31', '2026-09-01'))
        self.assertEqual((self.site.dates, after.dates), ('June 3 – Aug. 31, 2026', 'June 4 – Sept. 1, 2026'))
        self.assertIn('Aug. 26 – Sept. 1, 2026', after.heat)
        self.assertIn('June 4 – Sept. 1, 2026', after.preview)
        self.assertEqual({f['through'] for f in after.findings['findings'] if f['id'].split('.')[0] in ('applications', 'market', 'filings', 'both')}, {'2026-09-01'})
        self.assertEqual({(date.fromisoformat(f['through']) - date.fromisoformat(f['from'])).days + 1 - f['days'] for f in after.findings['findings'] if 'days' in f}, {0})

    def test_3_missing_records_are_never_read_as_zero_or_as_a_drop(self):
        walk = lambda n, day: row(f'BLD-ROOF-WT-2608{n:04d}', day, 'Walk-Thru - Re-Roof', f'{n} ROOF ST', 'Rio Vista')
        some = [walk(i + 1, date(2026, 8, 3) + timedelta(i // 3)) for i in range(12)] + [walk(i + 41, date(2026, 8, 24) + timedelta(i // 3)) for i in range(12)]
        site = Site(*collect(self.rows + some))
        f = site.found['applications.roof.30']
        self.assertEqual((f['comparable'], f['change_percent'], f['usable']), (False, None, False))
        self.assertIn('never reached us', f['change'])
        self.assertEqual(site.found['applications.pool.90']['headline'], 'No neighborhood had pool, spa or fountain applications on record, June 3 – Aug. 31, 2026.')
        self.assertFalse(site.found['applications.pool.90']['usable'])
        # No address had both kinds of filing, so the timelines leave the page instead of showing an old pair.
        self.assertIsNone(site.timelines)
        demo = [row('BLD-RDEM-26080900', self.last - timedelta(20), 'Demolition Permit', '1 VICTORIA PARK ST', 'Victoria Park')]
        self.assertIn('BLD-RDEM-26080900', Site(*collect(self.rows + demo)).timelines)

    def test_4_a_failed_or_shrunken_import_leaves_the_published_files_alone(self):
        state = {'built': '2026-09-01T05:02', 'collected': '2026-08-31T22:10:00', 'digest': 'x'}
        for fault in ({'side_effect': OSError('down')}, {'side_effect': ValueError('The latest week looks empty')}, {'return_value': collect(self.rows[: len(self.rows) // 2] + volume(self.last)[-400:])[:2]}):
            with tempfile.TemporaryDirectory() as work, mock.patch.object(D, 'newest', return_value='2026-09-01T22:10:00'), mock.patch.object(D, 'build', **fault):
                kept, changed, note = D.refresh(ROOT, state, work, self.now, old=lambda: self.data)
                self.assertEqual((kept, changed, list(Path(work).iterdir())), (state, False, []))
                self.assertRegex(note, '^(Failed|Held)')

    def test_4b_a_pair_from_different_days_is_never_installed(self):
        with tempfile.TemporaryDirectory() as folder:
            work, site = Path(folder) / 'work', Path(folder) / 'site'
            (site / 'assets/site-20261129').mkdir(parents=True)
            work.mkdir()
            old = {**self.data, 'through': '2026-08-30'}
            (site / D.FILE).write_text(json.dumps(old))
            (site / D.RECORD_FILE).write_text(json.dumps({'planning': ['kept'], 'through': '2026-08-30'}))
            (work / 'research.json').write_text(json.dumps(self.data))
            (work / 'records.json').write_text(json.dumps({**self.single, 'through': '2026-08-29'}))
            client.install_research(work, site)
            self.assertEqual(json.loads((site / D.FILE).read_text())['through'], '2026-08-30')
            (work / 'records.json').write_text(json.dumps(self.single))
            client.install_research(work, site)
            single = json.loads((site / D.RECORD_FILE).read_text())
            self.assertEqual(client.research_record(site), {'built': self.data['built'], 'collected': self.data['collected'], 'digest': D.digest(self.data)})
            self.assertEqual((json.loads((site / D.FILE).read_text())['through'], single['through'], single['planning']), ('2026-08-31', '2026-08-31', ['kept']))

    def test_5_an_incomplete_day_is_held_back_and_a_holiday_is_not(self):
        half = volume(self.last, low={date(2026, 8, 31): 3}) + builds('Victoria Park', 9, self.last)
        site = Site(*collect(half))
        self.assertEqual((collect(half)[0]['waiting'], site.week), (1, '2026-08-30'))
        self.assertIn('– Aug. 30, 2026', site.preview)
        self.assertEqual(site.dates, 'June 2 – Aug. 30, 2026')
        labor = date(2026, 9, 7)
        rows = volume(labor + timedelta(1), low={labor: 1}) + builds('Victoria Park', 9, self.last)
        self.assertEqual(collect(rows, labor + timedelta(2))[0]['through'], '2026-09-07')

    def test_6_recovery_publishes_on_the_next_run(self):
        state = {'built': '2026-08-31T05:02', 'collected': '2026-08-30T22:10:00', 'digest': 'x'}
        with tempfile.TemporaryDirectory() as work, mock.patch.object(D, 'newest', return_value='2026-09-01T22:10:00'):
            with mock.patch.object(D, 'build', side_effect=OSError('down')):
                state, changed, _ = D.refresh(ROOT, state, work, self.now, old=lambda: self.data)
                self.assertFalse(changed)
            with mock.patch.object(D, 'build', return_value=(self.data, self.single)):
                state, changed, note = D.refresh(ROOT, state, work, self.now + timedelta(minutes=30), old=lambda: self.data)
            self.assertTrue(changed)
            self.assertEqual((state['collected'], note), ('2026-09-01T22:10:00', 'Rebuilt through 2026-08-31: new records'))
            self.assertEqual({p.name for p in Path(work).iterdir()}, {'research.json', 'records.json'})
            self.assertEqual(D.due(state, state['collected'], self.now + timedelta(minutes=40)), '')


class CachedCopy(unittest.TestCase):
    def test_an_older_copy_published_by_accident_is_rebuilt_on_the_next_run(self):
        old, _, _ = collect(volume(TODAY - timedelta(1)), TODAY)
        with tempfile.TemporaryDirectory() as folder:
            site = Path(folder)
            (site / 'assets/site-20261129').mkdir(parents=True)
            (site / D.FILE).write_text(json.dumps(old))
            state = client.research_record(site)
        later = datetime(2026, 9, 3, 1, 0, tzinfo=D.ZONE)
        self.assertEqual(D.due(state, '2026-09-02T22:10:00', later), 'new records')


class BackendCounts(unittest.TestCase):
    FEED = {'version': 1, 'plans': {'from': '2026-07-01', 'through': '2026-12-20', 'areas': {'Victoria Park Civic Association': [5, 3], 'Flagler Village Civic Association': [4, 1]}},
            'impact': {'from': '2026-10-01', 'through': '2026-12-20', 'applications': 90, 'described': 80, 'mention': 40, 'addresses': 35, 'areas': {'Coral Ridge Association, Inc.': [30, 20]}}}

    def test_newer_counts_replace_the_held_ones_and_bad_ones_do_not(self):
        names = {a[0] for a in AREAS}
        feed = copy.deepcopy(self.FEED)
        feed['impact']['areas'] = {next(n for n in names if n.startswith('Coral Ridge')): [30, 20]}
        held = D.fixed(None, date(2026, 12, 27))
        got = D.fixed({'research': feed}, date(2026, 12, 27))
        self.assertEqual((got['plans']['through'], got['impact']['mention'], got['land']), ('2026-12-20', 40, held['land']))
        for change in ({'through': '2027-01-30'}, {'through': '2026-12-01'}, {'areas': {'Nowhere': [1, 1]}}, {'areas': {'Victoria Park Civic Association': [1, 2]}}, {'areas': None}):
            bad = copy.deepcopy(feed)
            bad['plans'].update(change)
            self.assertEqual(D.fixed({'research': bad}, date(2026, 12, 27))['plans'], held['plans'], change)
        rows = json.loads((ROOT / 'assets/site-20261129/atlas-20261212.json').read_text())
        data = {'fixed': got, 'through': '2026-12-25'}
        planning = {f['id']: f for f in F.held(data, rows)}['planning.vacant']
        self.assertEqual((planning['area'], planning['parcels'], planning['on_vacant'], planning['usable']), ('Victoria Park', 5, 3, True) if planning['vacant'] else None)


class Report(unittest.TestCase):
    def test_the_report_names_what_broke_and_when_the_next_refresh_is(self):
        def down(path):
            raise OSError('down')
        now = datetime(2026, 9, 2, 9, 0, tzinfo=D.ZONE)
        with mock.patch.object(D, 'newest', side_effect=OSError('down')):
            result = H.examine(now, get=down, read=lambda *a: down(''))
        self.assertTrue(result['problems'])
        self.assertEqual(result['due'], '')
        self.assertIn('Next refresh by Sept. 2, 11:15 p.m.', H.report(result, now))


if __name__ == '__main__':
    unittest.main()
