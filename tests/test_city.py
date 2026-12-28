"""The Intelligence opening: a view for every profession, and only sound counts."""
import importlib.util
import json
import sys
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

if not importlib.util.find_spec('bs4'):
    raise unittest.SkipTest('The release job has the publisher’s own dependencies')

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'publication-client'))
import audiences  # noqa: E402
import city  # noqa: E402
import findings  # noqa: E402
import research_data as D  # noqa: E402

DATA = json.loads((ROOT / D.FILE).read_text())
NEAR = {'count': 4, 'place': 'a story', 'dates': 'Dec. 1 – Dec. 7, 2026', 'view': '#view-a', 'at': (3900, 2300), 'mile': 161}
WEEK = {'filings.7': findings.filings(DATA, 7)}


def leads(**swap):
    """A sound finding for every view, with counts we choose."""
    made = {k: (v, {'head': 'Headline', 'dates': 'Fort Lauderdale, Dec. 1, 2026', 'days': 30, 'counts': {0: 3, 5: 9}, 'ask': {'layer': 'roof'}}) for k, v in audiences.load().items() if k != 'all'}
    return {**made, **{k: (made[k][0], v) for k, v in swap.items()}}


class CityTests(unittest.TestCase):
    def test_every_profession_gets_a_view_in_the_page_order(self):
        made = city.scenes(DATA, WEEK, leads(), NEAR)
        self.assertEqual([s['key'] for s in made], ['all', *(k for k in audiences.load() if k != 'all')])
        for scene in made:
            self.assertIn(scene['tab'].lower(), scene['label'].lower())  # The short name is part of the name a screen reader says.
            self.assertTrue(scene['line'] and scene['link'])

    def test_heights_are_the_counts_behind_the_headline(self):
        made = {s['key']: s for s in city.scenes(DATA, WEEK, leads(), NEAR)}
        self.assertEqual((made['developers']['counts'][0], made['developers']['counts'][5], sum(made['developers']['counts'])), (3, 9, 12))
        self.assertIn('leads with 9 addresses', made['developers']['line'])
        self.assertIn('layer=roof', made['contractors']['link'])
        self.assertEqual(made['residents']['ring'], [3900, 2300, 161])

    def test_a_view_without_a_sound_finding_shows_no_number(self):
        made = {s['key']: s for s in city.scenes(DATA, WEEK, leads(design=None), NEAR)}
        self.assertEqual(made['design']['counts'], [])
        self.assertNotRegex(made['design']['line'], r'\d')

    def test_a_week_with_nothing_on_record_has_no_opening(self):
        self.assertEqual(city.scenes(DATA, {'filings.7': {**WEEK['filings.7'], 'usable': False}}, leads(), NEAR), [])

    def test_a_tie_never_names_one_leader(self):
        self.assertEqual(city.said(['A'], 9), 'A leads with 9 addresses')
        self.assertEqual(city.said(['A', 'B'], 9), 'A and B tie at 9 addresses')
        self.assertEqual(city.said(['A', 'B', 'C', 'D'], 9), '4 neighborhoods tie at 9 addresses')

    def test_the_still_draws_for_lights_and_for_columns(self):
        made = {**city.model(ROOT, DATA, WEEK, leads(), NEAR), 'ground': ''}
        for scenes in (made['scenes'], [s for s in made['scenes'] if s['counts']]):
            ET.fromstring(city.still({**made, 'scenes': scenes}))

    def test_with_nothing_sound_to_show_the_page_keeps_a_plain_opening(self):
        self.assertIsNone(city.opening(ROOT / 'tests'))


if __name__ == '__main__':
    unittest.main()
