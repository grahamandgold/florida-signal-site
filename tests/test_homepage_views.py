"""The homepage strip and the views for different readers come from the records, and leave when the records do."""
import json
import re
import sys
import unittest
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "publication-client"))
try:
    import audiences
    import findings
    import front_page
    import research_data as D
    import snapshots
except ImportError:  # Beautiful Soup is installed only with the publication client.
    audiences = None

DATA = json.loads((ROOT / "assets/site-20261129/research-data.json").read_text())
MEETING = dict(government="Fort Lauderdale", title="City Commission", date="2027-01-05", starts_at="2027-01-05T18:00:00-05:00", watch_url="", verified_at="2026-12-27T00:30:00+00:00", valid_days=45, when="Jan. 5, 6 p.m.")


@unittest.skipIf(audiences is None, "needs the publication client's dependencies")
class HomepageViews(unittest.TestCase):
    def setUp(self):
        self.found = findings.index({"findings": findings.build(DATA, json.loads((ROOT / "assets/site-20261129/atlas-20261212.json").read_text()), front_page.datetime.now(front_page.ZONE))["findings"]})

    def test_every_view_has_what_both_pages_need(self):
        views = audiences.load()
        self.assertEqual(list(views)[1:], ["residents", "developers", "investors", "agents", "brokers", "contractors", "design", "land-use"])
        atlas = (ROOT / "assets/site-20261129/atlas.js").read_text()
        for key, view in list(views.items())[1:]:
            self.assertTrue(view["why"] and view["home"] and len(view["also"]) == 3, key)
            self.assertRegex(atlas, rf"(?m)^    '?{re.escape(key)}'?:\{{chart:", "the Research page needs a chart for each view")
            for title, href, hint in view["also"]:
                self.assertRegex(href, r"^(?:/|#|\?view=" + key + "&layer=)")

    def test_a_short_window_is_used_only_when_records_are_missing(self):
        clean = {**DATA, "gaps": {}}
        self.assertEqual(audiences.period(clean, ("roof",))[0], 90)
        end = date.fromisoformat(DATA["through"])
        broken = {**DATA, "gaps": {"roof": [[(end - D.timedelta(60)).isoformat(), (end - D.timedelta(50)).isoformat()]]}}
        self.assertEqual(audiences.period(broken, ("roof",))[0], 30)
        gone = {**DATA, "gaps": {"roof": [[(end - D.timedelta(5)).isoformat(), end.isoformat()]]}}
        self.assertIsNone(audiences.period(gone, ("roof",)), "no finding is better than a low count")

    def test_numbers_match_the_shared_findings(self):
        near = dict(count=3, place="the pier", dates="", view="")
        got = audiences.lead("developers", {"home": "build"}, {**DATA, "gaps": {}}, {}, near, [], self.found)
        f = self.found["applications.build.90"]
        self.assertIn(f"{f['leader_addresses']:,} address", got["head"])
        self.assertIn(f["leaders"][0], got["head"])
        self.assertIsNone(audiences.lead("land-use", {"home": "meetings"}, DATA, {}, near, [], self.found), "no meetings, no list")

    def test_the_strip_states_dated_facts_and_drops_old_ones(self):
        week, day = self.found["filings.7"], date.fromisoformat(DATA["through"])
        bar = front_page.pulse(week, DATA, [MEETING], [], day)
        self.assertIn(f"{week['filings']:,}", bar)
        self.assertIn("Fort Lauderdale City Commission", bar)
        self.assertNotIn("Set for a vote", bar)
        late = front_page.pulse(week, DATA, [MEETING], [], day + D.timedelta(5))
        self.assertNotIn(f"{week['filings']:,}", late, "a week-old count is not current")
        self.assertEqual(front_page.pulse(week, DATA, [], [], day + D.timedelta(5)), "")

    def test_only_a_vote_still_ahead_is_called_a_vote(self):
        key, when = next((k, v) for k, v in front_page.PASSED.items() if isinstance(v, str))
        story = dict(article_id=key, canonical_path="/news/x/", headline="A <vote>")
        week = self.found["filings.7"]
        self.assertIn("A &lt;vote&gt;", front_page.pulse(week, DATA, [MEETING], [story], date.fromisoformat(when)))
        self.assertNotIn("Set for a vote", front_page.pulse(week, DATA, [MEETING], [story], date.fromisoformat(when) + D.timedelta(1)))


if __name__ == "__main__":
    unittest.main()
