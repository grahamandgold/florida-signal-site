"""The look every inside page shares with the homepage: one header with a picture, story pictures on lists, and the story layout.

Pictures are licensed Adobe Stock files, the owner's own aerial, or Broward County aerials in a night tone.
See assets/site-20261129/PHOTO-PROVENANCE.md. A picture never stands in for a specific project unless its caption says so.
"""
import re
from html import escape

import city
import front_sections
import sharing
import story_visuals
from bs4 import BeautifulSoup

ASSET = "/assets/site-20261129/"
OWN = "Photo: Andrew Gillfillan."
COUNTY = "Aerial: Broward County Property Appraiser, 2025."
# page: (picture, width, height, caption, where the subject sits)
HEROES = {
    "search": ("downtown", 2000, 909, "The New River through downtown Fort Lauderdale. " + COUNTY, "50% 50%"),
    "nearby": ("isles", 2000, 909, "Las Olas and the Intracoastal Waterway. " + COUNTY, "60% 50%"),
    "field": ("beach", 2000, 909, "Sunrise Boulevard at the beach. " + COUNTY, "50% 50%"),
    "calendar": ("skyline", 1990, 737, "Fort Lauderdale’s skyline.", "50% 60%"),
    "development": ("cranes", 2000, 1000, "Construction cranes in downtown Fort Lauderdale. Not a project on this page.", "50% 40%"),
    "letters": ("port", 2000, 951, "Port Everglades and downtown Fort Lauderdale. " + OWN, "70% 40%"),
    "condo": ("condo-sunrise", 1747, 825, "Condo towers near the Port Everglades inlet, Fort Lauderdale. " + OWN, "50% 50%"),
    "brief": ("sunrise-200", 1300, 867, "200 E. Sunrise Blvd. " + COUNTY, "50% 50%"),
    "about": ("inlet-beach", 2000, 945, "The Port Everglades inlet and Fort Lauderdale’s beach. " + OWN, "60% 50%"),
    "partner": ("las-olas-towers", 2000, 1000, "The Las Olas Boulevard financial district, Fort Lauderdale.", "50% 50%"),
    "missing": ("waterfront", 2000, 1000, "Fort Lauderdale waterfront neighborhoods.", "50% 50%"),
}


def node(markup):
    return BeautifulSoup(markup, "html.parser").find()


def banner(page):
    """The picture and its caption. Decorative for screen readers: the caption says what it is."""
    name, w, h, words, at = HEROES[page]
    pic = (f'<picture><source media="(max-width:759px)" srcset="{ASSET}look/{name}-phone.webp"/>'
           f'<img alt="" decoding="async" fetchpriority="high" height="{h}" src="{ASSET}look/{name}.webp" style="object-position:{at}" width="{w}"/></picture>')
    return pic, f'<p class="open-credit">{escape(words)}</p>'


def hero(doc, page, out=None):
    """Turns a page's own opening into the shared header. The words don't change."""
    top = doc.select_one("main .page-top")
    if not top:
        return
    top.name = "div"
    made = city.opening(out) if page == "research" and out else None
    if made:
        # Intelligence opens on its own maps and filings, not a photograph.
        section = node('<section class="opening" data-look="city"></section>')
        top.wrap(section)
        section.insert(0, node(made[0]))
        section.append(node(made[1]))
        doc.head.append(node(f'<script defer src="{ASSET}city.js"></script>'))
        return
    if page not in HEROES:
        section = node('<section class="opening plain"></section>')
        top.wrap(section)
        return
    pic, words = banner(page)
    section = node(f'<section class="opening" data-look="{HEROES[page][0]}"></section>')
    top.wrap(section)
    section.insert(0, node(pic))
    section.append(node(f'<div class="wrap">{words}</div>'))


def maps(doc, page):
    """The field map and Nearby keep their own tools. They get the same opening and the same colors."""
    if page == "field":
        head = doc.select_one(".live-map-stage__head")
        opening = node('<div class="wrap page-top"></div>')
        opening.append(head.h1.extract())
        words = head.select_one("p").extract()
        words["class"] = "dek"
        opening.append(words)
        near = head.select_one(".in-nearby")
        if near:
            near["class"] = "btn-line"
            opening.append(near.extract())
        for empty in head.select("p, div"):
            if not empty.get_text(strip=True) and not empty.find(True):
                empty.decompose()
        doc.main.insert(0, opening)
        rail = doc.select_one(".corridor-editorial__grid")
        if rail and not rail.select_one("figure"):
            # Licensed for editorial use only: it stays beside the rail filings, dated, and never in advertising.
            rail.append(node(f'<figure class="rail-pic"><img alt="A yellow Brightline train at the Fort Lauderdale station, seen from above." height="800" loading="lazy" src="{ASSET}look/brightline-2022.webp" width="1200"/>'
                             '<figcaption>Brightline at the Fort Lauderdale station, Nov. 13, 2022.</figcaption></figure>'))
    if page == "nearby":
        pic, words = banner(page)
        back = node('<div class="nb-back" aria-hidden="true"></div>')
        back.append(node(pic))
        doc.main.insert(0, back)
        doc.select_one(".nb-layout").append(node(words))


def shot(article, coverage, out, eager=False):
    """The story's own reviewed picture, for lists. A regional view says so."""
    photo = next((m for m in article.get("media") or [] if m.get("role") == "photo"), None)
    if photo:
        src, alt, sizes, wide = photo["source_url"].removeprefix("https://thefloridasignal.com"), photo.get("alt") or "", "", False
    else:
        view = story_visuals.aerial(article, coverage, out)
        if not view:
            return None
        src, alt, sizes, wide = view["src"], view["alt"], view["sizes"], not view["area"]
    sizes = re.sub(r'sizes="[^"]*"', 'sizes="(max-width:759px) 100vw, 580px"', sizes)
    tag = '<span class="shot-note">Area view</span>' if wide else ""
    return node(f'<a class="shot" href="{article["canonical_path"]}" tabindex="-1" aria-hidden="true">'
                f'<img alt="{alt}" decoding="async" height="660" loading="{"eager" if eager else "lazy"}" src="{src}"{sizes} width="1200"/>{tag}</a>')


def listing(doc, articles, coverage, out):
    """Pictures on the News page and on Projects by stage."""
    by = {a["canonical_path"]: a for a in articles}
    for k, card in enumerate(doc.select(".story-list article, .stage-list .ed-row")):
        a = by.get(card.select_one("h3 a")["href"])
        pic = a and shot(a, coverage, out, k < 2)
        if pic:
            body = doc.new_tag("div")
            body["class"] = "card-say"
            for child in list(card.children):
                body.append(child.extract())
            settled = front_sections.result(a)
            if settled:
                body.append(node(f'<p class="stamp">{escape(front_sections.tag(settled))}</p>'))
            card.append(pic)
            card.append(body)


def stages(doc):
    """A line of the stages on the page, each a link to its group."""
    groups = doc.select(".stage-group")
    steps = []
    for g in groups:
        g["id"] = "stage-" + re.sub(r"[^a-z]+", "-", g.h2.get_text().lower()).strip("-")
        n = len(g.select(".ed-row"))
        steps.append(f'<li><a href="#{g["id"]}"><b>{escape(g.h2.get_text())}</b><span>{n} project{"" if n == 1 else "s"}</span></a></li>')
    if steps:
        groups[0].insert_before(node(f'<ol class="stage-line" aria-label="Stages">{"".join(steps)}</ol>'))


def contents(doc):
    """Long reading pages get a short list of their sections beside the text."""
    text = doc.select_one("main .reading")
    heads = text.select("h2") if text else []
    if len(heads) < 3:
        return
    links = []
    for h in heads:
        h["id"] = h.get("id") or re.sub(r"[^a-z]+", "-", h.get_text().lower()).strip("-")
        links.append(f'<li><a href="#{h["id"]}">{escape(h.get_text())}</a></li>')
    text["class"] = ["prose", "reading"]
    text.wrap(node('<div class="wrap with-list"></div>'))
    text.insert_before(node(f'<nav class="on-page" aria-label="On this page"><ul>{"".join(links)}</ul></nav>'))


def story(doc, article):
    """Headline beside the picture, then the text with its records alongside. Only the order on the page changes."""
    box = doc.select_one("main article")
    head, body, rail = (node(f'<div class="{c}"></div>') for c in ("st-head", "st-body", "st-rail"))
    say = node('<div class="st-say"></div>')
    for part in box.select(":scope>.eyebrow, :scope>h1, :scope>.dek, :scope>p.meta"):
        say.append(part.extract())
    settled = front_sections.result(article)
    if settled:
        say.h1.insert_before(node(f'<p class="stamp">{escape(front_sections.tag(settled))}</p>'))
    share = lambda: node(sharing.row(article["canonical_path"], article.get("display_headline") or say.h1.get_text(), "story"))
    say.append(share())
    head.append(say)
    pic = box.select_one(":scope>figure.article-photo, :scope>figure.in-locator, :scope>figure.ed-feature-pic")
    if pic:
        head.append(pic.extract())
    for part in box.select(":scope>.source-trail, :scope>.article-signup"):
        rail.append(part.extract())
    related = box.select_one(":scope>.related-stories")
    if related:
        related.extract()
    for child in list(box.children):
        body.append(child.extract())
    # A reported article gets the classic layout: a wide picture, one column of text, and the records after it.
    # A short item built from records keeps them alongside. An editor doesn't choose. The story's own shape does.
    if body.select_one("h2, blockquote, figure") or len(body.select(":scope>p:not(.editorial-disclosure)")) >= 9:
        box["class"] = "st-full"
    body.append(share())
    for part in (head, body, rail) + ((related,) if related else ()):
        box.append(part)
    card = doc.select_one("main>.story-research")
    if card:
        rail.insert(0, card.extract())
