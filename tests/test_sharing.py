"""Share rows and the graphics people can post."""
import importlib.util
import sys
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

if not importlib.util.find_spec('bs4'):
    raise unittest.SkipTest('The release job has the publisher’s own dependencies')
from bs4 import BeautifulSoup  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "publication-client"))
import interior  # noqa: E402
import share_cards  # noqa: E402
import sharing  # noqa: E402

TITLE = 'A "quoted" headline & <more>, 50% done'


def row(*args, **more):
    return BeautifulSoup(sharing.row(*args, **more), "html.parser").select_one(".share")


class SharingTests(unittest.TestCase):
    def test_every_network_gets_the_exact_headline_and_page(self):
        share = row("/news/fsa_1/", TITLE, "story")
        for net, field in (("x", "url"), ("facebook", "u"), ("linkedin", "url")):
            link = urlsplit(share.select_one(f"[data-net={net}]")["href"])
            asked = parse_qs(link.query)
            page = urlsplit(asked[field][0])
            self.assertEqual((page.scheme, page.netloc, page.path), ("https", "thefloridasignal.com", "/news/fsa_1/"))
            self.assertEqual(parse_qs(page.query), dict(utm_source=[net], utm_medium=["share"], utm_campaign=["story"]))
            if net == "x":
                self.assertEqual(asked["text"], [TITLE])
        mail = parse_qs(urlsplit(share.select_one("[data-net=email]")["href"]).query)
        self.assertEqual(mail["subject"], [TITLE])
        self.assertTrue(mail["body"][0].startswith(TITLE + "\n\nhttps://thefloridasignal.com/news/fsa_1/"))
        self.assertEqual((share["data-title"], share["data-url"]), (TITLE, "https://thefloridasignal.com/news/fsa_1/"))

    def test_a_link_to_part_of_a_page_keeps_its_place(self):
        link = parse_qs(urlsplit(row("/research/#parcel", "Look", "view").select_one("[data-net=x]")["href"]).query)["url"][0]
        self.assertEqual((urlsplit(link).path, urlsplit(link).fragment), ("/research/", "parcel"))

    def test_no_social_network_code_is_loaded(self):
        share = row("/news/fsa_1/", TITLE, "story")
        self.assertEqual(share.select("script,iframe,img"), [])
        for link in share.select("a[target]"):
            self.assertIn("noopener", link["rel"])
        self.assertNotIn("://", (ROOT / "assets/site-20261129/share.js").read_text().replace("https://x.com/intent/post", "").replace(
            "https://www.facebook.com/sharer/sharer.php", "").replace("https://www.linkedin.com/sharing/share-offsite/", ""))

    def test_every_graphic_has_a_page_a_card_and_a_sitemap_entry(self):
        site = (ROOT / "sitemap.xml").read_text()
        cards = {p[0] for p in share_cards.PAGES}
        for slug in sharing.GRAPHICS:
            self.assertTrue((ROOT / f"graphics/{slug}/index.html").is_file())
            self.assertIn(f"graphics/{slug}/", interior.PAGES)
            self.assertIn(f"graphics/{slug}", cards)
            self.assertIn(f"https://thefloridasignal.com/graphics/{slug}/<", site)
        self.assertEqual(len(site.split("<loc>")) - 1, len(set(site.split("<loc>"))) - 1)


if __name__ == "__main__":
    unittest.main()
