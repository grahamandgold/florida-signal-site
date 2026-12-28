"""The homepage ticker, weekly counts, decisions and the views for different readers come from the records, and leave when the records do."""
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
    import calls
    import findings
    import front_page
    import front_sections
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

    def test_the_ticker_lists_set_meetings_and_nothing_when_there_are_none(self):
        bar = front_sections.ticker([MEETING, {**MEETING, "title": "City Commission workshop"}, {**MEETING, "starts_at": ""}])
        self.assertEqual(bar.count("<li"), 1)
        self.assertIn("Tue., Jan. 5, 6 p.m.", bar)
        self.assertIn("Fort Lauderdale City Commission", bar)
        self.assertNotIn("Watch live", bar, "no stream, no mention of one")
        self.assertIn("Watch live", front_sections.ticker([{**MEETING, "watch_url": "https://example.com/"}]))
        self.assertEqual(front_sections.ticker([]), "")

    def test_the_week_gives_counts_without_a_comparison(self):
        week = self.found["filings.7"]
        made = front_sections.week(DATA, week, [])
        self.assertIn(f"{week['filings']:,} permit filings", made)
        self.assertNotRegex(made, r"week before|[Uu]p \d|[Dd]own \d")
        end = date.fromisoformat(DATA["through"]).isoformat()
        self.assertNotIn("Re-roofing", front_sections.week({**DATA, "gaps": {"roof": [[end, end]]}}, week, []), "a short count is left out")

    def test_a_decision_needs_the_exact_story_revision(self):
        key, known = next((k, v) for k, v in front_sections.DECISIONS.items() if v.get("result"))
        story = dict(article_id=key, revision_id=known["revision"], canonical_path="/news/x/", headline="A <vote>", stage_label="scheduled_vote", published_at="2026-12-01T03:43:35Z")
        self.assertEqual(front_page.stage(story), known["result"])
        self.assertEqual(front_page.note(story, date(2027, 1, 5)), "")
        old = {**story, "revision_id": "another"}
        self.assertIsNone(front_sections.decision(old))
        self.assertEqual(front_page.stage(old), "Scheduled for consideration")
        self.assertNotIn(known["next"], front_sections.following([old, old]))
        self.assertEqual(front_sections.featured([old], date(2026, 12, 28)), [])

    def test_every_decision_names_its_record(self):
        for key, d in front_sections.DECISIONS.items():
            with self.subTest(key):
                self.assertRegex(d["revision"], r"^rev_[0-9A-Z]{26}$")
                if d.get("waiting"):
                    continue
                self.assertIn(d["result"], ("Approved", "Denied", "Deferred", "Withdrawn"))
                self.assertLessEqual(d["date"], date.today().isoformat())
                self.assertTrue(d["next"] and d["item"] and re.match(r"https://\w+\.legistar\.com/", d["source"]))

    def test_a_sponsor_is_labeled_and_only_runs_between_its_dates(self):
        row = dict(slot="week", name="A <Builder>", line="Homes since 1990.", url="https://example.com/", **{"from": "2027-01-04", "through": "2027-01-10"})
        made = calls.sponsor("week", date(2027, 1, 5), [row])
        self.assertIn("<b>Sponsored</b>", made)
        self.assertIn('rel="sponsored noopener"', made)
        self.assertIn("A &lt;Builder&gt;", made)
        for day, slot in ((date(2027, 1, 3), "week"), (date(2027, 1, 11), "week"), (date(2027, 1, 5), "maps")):
            self.assertEqual(calls.sponsor(slot, day, [row]), "")
        for bad in ({"slot": "lead"}, {"url": "http://example.com/"}, {"name": ""}):
            with self.assertRaises(ValueError):
                calls.checked([{**row, **bad}])

    def test_the_main_invitation_follows_the_my_signal_switch(self):
        self.assertIn("/my-signal/#join", calls.header(True))
        self.assertNotIn("my-signal", calls.header(False) + calls.top(False) + calls.line("week", False) + calls.line("maps", False))
        self.assertIn("Join My Signal", calls.top(True))

    def test_the_sunrise_picture_leaves_when_its_numbers_do(self):
        s = front_sections.SCENE
        wrong = {**DATA, "applications": DATA["applications"][:-400]}
        self.assertEqual(front_sections.scene(wrong, date.fromisoformat(s["through"])), "")
        self.assertEqual(front_sections.scene(DATA, date.fromisoformat(s["expires"]) + D.timedelta(1)), "")


if __name__ == "__main__":
    unittest.main()
