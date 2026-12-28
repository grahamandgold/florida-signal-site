"""The Intelligence opening: only sound counts, and the same ones the research tools show."""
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
import city  # noqa: E402
import findings  # noqa: E402
import research_data as D  # noqa: E402

DATA = json.loads((ROOT / D.FILE).read_text())


def facts(**change):
    found = {f'applications.{k}.{city.DAYS}': findings.applications(DATA, k, city.DAYS) for k, *_ in city.WORK}
    found['filings.7'] = findings.filings(DATA, 7)
    for key, value in change.items():
        found[key.replace('_', '.')].update(value)
    return found


class CityTests(unittest.TestCase):
    def test_every_height_is_the_count_the_map_shows(self):
        made = city.scenes(DATA, facts())
        self.assertGreater(len(made), 1)
        for scene in made:
            if scene['key'] == 'week':
                self.assertEqual(scene['counts'], [])
                continue
            areas = D.tally(DATA, scene['key'], *D.window(DATA, city.DAYS))['areas']
            self.assertEqual({i: n for i, n in enumerate(scene['counts']) if n}, areas)
            self.assertIn(f'{max(scene["counts"])} addresses', scene['line'])

    def test_a_count_with_records_missing_is_left_out(self):
        first = next(s['key'] for s in city.scenes(DATA, facts()) if s['key'] != 'week')
        held = city.scenes(DATA, facts(**{f'applications_{first}_{city.DAYS}': {'usable': False}}))
        self.assertNotIn(first, [s['key'] for s in held])
        self.assertNotIn('week', [s['key'] for s in city.scenes(DATA, facts(filings_7={'usable': False}))])

    def test_a_tie_never_names_one_leader(self):
        self.assertEqual(city.said(['A'], 9), 'A leads with 9 addresses')
        self.assertEqual(city.said(['A', 'B'], 9), 'A and B tie at 9 addresses')
        self.assertEqual(city.said(['A', 'B', 'C', 'D'], 9), '4 neighborhoods tie at 9 addresses')

    def test_the_still_draws_for_lights_and_for_columns(self):
        made = {**city.model(ROOT, DATA, facts()), 'ground': ''}
        for scenes in (made['scenes'], [s for s in made['scenes'] if s['key'] != 'week']):
            ET.fromstring(city.still({**made, 'scenes': scenes}))

    def test_with_nothing_sound_to_show_the_page_keeps_a_plain_opening(self):
        self.assertIsNone(city.opening(ROOT / 'tests'))


if __name__ == '__main__':
    unittest.main()
