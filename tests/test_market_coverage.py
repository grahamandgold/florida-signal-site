"""Release coverage tests use the same registry as the signed reader."""
import ast
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("markets", ROOT / "publication-client/markets.py")
markets = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(markets)


def story(county, city=None, scope="site"):
    terms = [dict(kind="county", slug=county)]
    if city:
        terms.append(dict(kind="municipality", slug=city))
    return dict(taxonomy=terms, geography_display=dict(scope=scope))


class MarketCoverage(unittest.TestCase):
    def setUp(self):
        self.data = markets.load()
        self.broward, self.palm = self.data["markets"]

    def test_current_public_boundary_matches_existing_signup_service(self):
        self.assertEqual(self.data["release_order"], ["broward", "palm-beaches"])
        self.assertEqual([len(m["cities"]) for m in self.data["markets"]], [31,39])
        self.assertEqual(list(self.broward["desks"]), ["fort-lauderdale"])
        self.assertFalse(self.palm["public"])
        tree = ast.parse((ROOT/"server.py").read_text())
        config = {node.targets[0].id:ast.literal_eval(node.value)
                  for node in tree.body if isinstance(node, ast.Assign)
                  and getattr(node.targets[0], "id", "") in {"BROWARD_CITIES", "ACTIVE_CITY"}}
        self.assertEqual(config["BROWARD_CITIES"], {c["slug"] for c in self.broward["cities"]})
        self.assertEqual(config["ACTIVE_CITY"], self.data["permit_city"])
        markets.validate_routes(ROOT,self.data)

    def test_news_is_separate_from_a_permit_desk(self):
        scopes = [markets.location(story("broward", "hallandale-beach"), self.data)]
        directory = {slug:(url,live) for slug,_,url,live in markets.desk_directory(self.data,scopes)}
        self.assertEqual(directory["hallandale-beach"], ("/news/?place=broward/hallandale-beach",False))
        self.assertEqual(directory["fort-lauderdale"], ("/fort-lauderdale/",True))
        self.assertEqual(directory["oakland-park"], ("",False))
        self.assertNotIn("west-palm-beach",directory)
        self.assertEqual(markets.location({},self.data),[])
        for scope in ("unincorporated", "countywide"):
            self.assertEqual(markets.location(story("broward",scope=scope),self.data)[0][1],scope)

    def test_city_qualifies_a_local_tag_from_the_signed_place(self):
        for city, name in [('fort-lauderdale','Fort Lauderdale'), ('hallandale-beach','Hallandale Beach')]:
            article = story('broward', city)
            for kind in ('neighborhood','corridor','district','redevelopment-area','area'):
                article['geography_display'].update(kind=kind, display_label='East End')
                self.assertEqual(markets.place_label(article,self.data), 'East End, ' + name)
                self.assertEqual(markets.place_label(article,self.data, 'East End, ' + name), 'East End, ' + name)
            article['geography_display'].update(kind='municipality', display_label=name)
            self.assertEqual(markets.place_label(article,self.data), name)
        self.palm['public'] = True
        next_city = story('palm-beach','boca-raton')
        next_city['geography_display'].update(kind='neighborhood',display_label='Downtown')
        self.assertEqual(markets.place_label(next_city,self.data), 'Downtown, Boca Raton')

    def test_unspecified_or_ambiguous_city_stays_unqualified(self):
        article = story('broward')
        article['geography_display'].update(kind='district',display_label='Central Beach')
        self.assertEqual(markets.place_label(article,self.data), 'Central Beach')
        for city in ('fort-lauderdale','hallandale-beach'):
            article['taxonomy'].append(dict(kind='municipality',slug=city))
        self.assertEqual(markets.place_label(article,self.data), 'Central Beach')
        for kind, label in [('facility','FLL Airport'),('county','Broward County')]:
            article = story('broward','fort-lauderdale')
            article['geography_display'].update(kind=kind,display_label=label)
            self.assertEqual(markets.place_label(article,self.data), label)

    def test_palm_beach_county_is_separate_from_the_town(self):
        for record in [story("palm-beach", "palm-beach"),story("broward","boca-raton"),
                       story("broward", "unknown"),story("palm-beach","fort-lauderdale")]:
            with self.assertRaises(ValueError):
                markets.location(record,self.data)
        # A private simulation toggles only the in-memory fixture.
        self.palm["public"] = True
        for place in self.palm["cities"]:
            slug = place["slug"]
            self.assertEqual(markets.location(story("palm-beach",slug),self.data),
                             [("palm-beaches",slug,place["name"])])
        self.assertEqual(markets.home_market(self.data)["market"], "broward")

    def test_inactive_route_and_duplicate_place_are_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/"fixture.json"
            self.palm["desks"]["boca-raton"] = {"route":"/boca-raton/"}
            path.write_text(json.dumps(self.data))
            with self.assertRaises(ValueError):
                markets.load(path)
            self.palm["desks"].clear()
            self.palm["cities"].append(self.palm["cities"][0])
            path.write_text(json.dumps(self.data))
            with self.assertRaises(ValueError):
                markets.load(path)
