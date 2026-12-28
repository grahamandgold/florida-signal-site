"""The shared look: page openings, list pictures and the two story layouts."""
import importlib.util
import sys
import unittest
from pathlib import Path

if not importlib.util.find_spec('bs4'):
    raise unittest.SkipTest('The release job has the publisher’s own dependencies')
from bs4 import BeautifulSoup  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "publication-client"))
import look  # noqa: E402
import publishing_site  # noqa: E402
import reader_edition  # noqa: E402

NONE = dict(article_id="fsa_none", revision_id="rev_none", canonical_path="/news/fsa_none/", headline="Headline")


def page(blocks):
    body = "".join(publishing_site.block(b) for b in blocks)
    return BeautifulSoup(
        '<main class="editorial-reading"><article><p class="eyebrow">Place</p><h1>Headline</h1><figure class="in-locator story-place"><img alt="a" src="x.jpg"/></figure>'
        f'<p class="dek">Dek</p><p class="meta">By A Reporter</p>{body}<section class="source-trail"><h2>Sources</h2></section>'
        '<p class="small editorial-disclosure">Note</p><section class="article-signup"><h2>Get it</h2></section></article></main>', "html.parser")


def text(n):
    return dict(type="paragraph", text=f"Paragraph {n}.")


class LookTests(unittest.TestCase):
    def test_every_opening_picture_exists_in_both_sizes(self):
        for name, width, height, words, _ in look.HEROES.values():
            for file in (f"{name}.webp", f"{name}-phone.webp"):
                self.assertTrue((ROOT / "assets/site-20261129/look" / file).is_file(), file)
            self.assertTrue(words.endswith("."))

    def test_editorial_only_photo_never_opens_a_page_or_reaches_advertising(self):
        self.assertFalse(any("brightline" in hero[0] for hero in look.HEROES.values()))
        self.assertNotIn("brightline", (ROOT / "advertise/index.html").read_text().lower())

    def test_a_short_record_item_keeps_its_records_alongside(self):
        doc = page([text(1), text(2), dict(type="callout", kind="whats_next", text="Next.")])
        look.story(doc, NONE)
        article = doc.article
        self.assertNotIn("st-full", article.get("class", []))
        self.assertEqual([c["class"][0] for c in article.find_all("div", recursive=False)], ["st-head", "st-body", "st-rail"])
        self.assertEqual(article.select_one(".st-rail .source-trail h2").get_text(), "Sources")

    def test_a_reported_article_gets_the_classic_layout_with_nothing_lost(self):
        doc = page([text(1), dict(type="heading", text="A subhead"), text(2),
                    dict(type="quote", text="A quote.", attribution="A source"), dict(type="list", items=["One", "Two"])])
        look.story(doc, NONE)
        self.assertEqual(doc.article["class"], "st-full")
        body = doc.select_one(".st-body")
        self.assertEqual([c.name for c in body.find_all(recursive=False)], ["p", "h2", "p", "blockquote", "ul", "p", "div"])  # The share row comes last.
        self.assertEqual(body.blockquote.cite.get_text(), "A source")
        self.assertEqual(len(doc.select("h1")), 1)

    def test_a_long_story_counts_as_reported_even_without_subheads(self):
        doc = page([text(n) for n in range(9)])
        look.story(doc, NONE)
        self.assertEqual(doc.article["class"], "st-full")

    def test_the_menu_leads_with_news_and_keeps_projects_under_intelligence(self):
        self.assertEqual([label for _, label in reader_edition.NAV], ["News", "Intelligence", "Newsletters", "Site Brief"])
        tools = {url: label for _, rows in reader_edition.TOOLS for url, label, _, _ in rows}
        self.assertEqual(tools["/development/"], "Projects by stage")
        self.assertTrue(all(key in reader_edition.ico for _, rows in reader_edition.TOOLS for *_, key in rows))


if __name__ == "__main__":
    unittest.main()
