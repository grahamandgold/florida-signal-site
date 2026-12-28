"""Interior layouts for the final signed site. Content is taken from the verified build."""

import json
import re
from pathlib import Path

import look
import markets
import next_market
import phone
import reader_edition
import research_data
import research_edition
import sharing
import story_research
import story_visuals
from reader_edition import VERSION
from bs4 import BeautifulSoup

ASSET = "/assets/site-20261129/"

# Filenames for the specific public shells. Never modify a feed, email, asset or redirect.
DESKS = {
    "fort-lauderdale/graphics/": ("room", "Data Room"),
    "fort-lauderdale/neighborhoods/": ("field", "Field map"),
}
# Reading pages use the light design. Maps and research tools keep the dark one.
LIGHT = {"home", "news", "story", "about", "privacy", "letters", "condo", "search", "calendar", "missing", "brief", "development", "partner", "graphics", "graphic"}
PAGES = {
    "news/": "news",
    "about/": "about",
    "privacy/": "privacy",
    "newsletters/": "letters",
    "newsletters/condo-watch/": "condo",
    "search/": "search",
    "nearby/": "nearby",
    "research/": "research",
    "meetings/": "calendar",
    "site-brief/": "brief",
    "advertise/": "partner",
    "development/": "development",
    "graphics/": "graphics",
    **{f"graphics/{slug}/": "graphic" for slug in sharing.GRAPHICS},
    "404.html": "missing",
}


def node(markup):
    return BeautifulSoup(markup, "html.parser").find()


def story(doc):
    article = doc.select_one("main article")
    meta = article.select_one("p.meta")
    if not meta:
        return
    article.insert_before(node('<a class="in-back" href="/news/">All stories</a>'))
    # Add context outside the signed article copy. Do not change source, author or time.
    # Lead art belongs with the headline, ahead of a long summary on phones.
    lead = article.select_one("figure.article-photo, figure.in-locator, figure.ed-feature-pic")
    if lead:
        lead.img["loading"]="eager"
        article.h1.insert_after(lead.extract())
    sources = article.select_one(".source-trail")
    if sources:
        sources["id"] = sources.get("id", "sources")
        meta.append(node(f'<a class="in-source-link" href="#{sources["id"]}">See the sources</a>'))


def prepare(out, feed, shell, coverage):
    out = Path(out)
    pages = {}
    areas = {}
    activity = json.loads((out / research_data.FILE).read_text())
    for a in feed["articles"]:
        url = a["canonical_path"]
        path = out / url.strip("/") / "index.html"
        d = BeautifulSoup(path.read_text(), "html.parser")
        if d.select_one("figure.story-place a.view-nearby"):
            slug = story_visuals.aerial(a, coverage)["area"]
            view = story_visuals.VIEWS[slug]
            areas[slug] = dict(lat=view["lat"], lon=view["lon"], name=view["area"], url=url)
        story(d)
        promo = story_research.card(a, coverage, out, activity)
        if promo:
            # Outside the signed copy, after the article's own sources.
            d.select_one("main article").insert_after(node(promo))
        look.story(d, a)
        pages[path] = (d, "story")
    for rel in list(PAGES) + list(DESKS):
        path = out / rel
        if rel.endswith("/"):
            path = path / "index.html"
        if not path.is_file():
            continue
        d = BeautifulSoup(path.read_text(), "html.parser")
        if not (d.header and d.footer):
            continue
        if not d.select_one(".ed-head"):
            shell(d, coverage)
        if rel in DESKS:
            page, title = DESKS[rel]
            d.body["data-desk"] = ""
            for bar in d.select(".fs-research-nav, .live-bar"):
                bar.decompose()
            if d.select_one('script[src^="/app.js"]'):
                anchors = [[c["name"], c["lat"], c["lon"]] for c in markets.home_market(coverage)["cities"]]
                js = d.new_tag("script", src=ASSET + "inside-maps.js")
                js["data-anchors"] = json.dumps(anchors, separators=(",", ":"))
                d.select_one('script[src^="/app.js"]').insert_before(js)
                js.insert_before(d.new_tag("script", src=ASSET + "road-names.js"))
            if d.h1:
                d.h1.string = title
            if page == "room":
                d.select_one(".data-room-map-stage__head h2").string = "Permit applications"
                d.select_one(".data-room-map-panel h3").string = "Where filings cluster"
        else:
            page = PAGES[rel]
        if page == "nearby":
            # Regenerate from signed public rows. A withdrawal or revision removes
            # the previous link. No inference from a street, name or distance.
            links = d.select_one("#nb-reporting")
            links["data-views"] = json.dumps(areas, separators=(",", ":"))
            for article in feed["articles"]:
                for entity in article.get("entities") or []:
                    if entity.get("type") != "record":
                        continue
                    kind = entity.get("record_kind")
                    if kind not in ("planning_request", "recorded_document", "permit", "permit_application"):
                        continue
                    ref = d.new_tag("a", href=article["canonical_path"])
                    ref["data-kind"] = kind
                    ref["data-record"] = entity["label"]
                    ref.string = article.get("display_headline") or article["headline"]
                    links.append(ref)
        if page == "room":
            d.select_one(".data-room-map-stage__head .eyebrow").decompose()
            d.select_one(
                ".data-room-map-panel p:not(.eyebrow)"
            ).string = (
                "Choose a point to see the filing. Switch to heat to compare activity across the city."
            )
            d.select_one(".data-room-map-panel .eyebrow").string = "Map tools"
        pages[path] = (d, page)
    lots = {}
    for article in feed["articles"]:
        for entity in article.get("entities") or []:
            folio = re.fullmatch(r"Parcel (\w{12})", entity.get("label") or "") if entity.get("type") == "parcel" else None
            if folio:
                lots.setdefault(folio[1], [article["canonical_path"], article.get("display_headline") or article["headline"]])
    research_edition.build(out, pages, lots)
    home = BeautifulSoup((out / "index.html").read_text(), "html.parser")
    pages[out / "index.html"] = (home, "home")
    for path, (d, page) in pages.items():
        d.body["data-inside"] = page
        if page in LIGHT:
            d.body["data-tone"] = "light"
        else:
            d.head.append(node(f'<link rel="stylesheet" href="{ASSET}inside.css?v={VERSION}">'))
        d.head.append(node(f'<link rel="stylesheet" href="{ASSET}front.css?v={VERSION}">'))
        if page in ("news", "development"):
            look.listing(d, feed["articles"], coverage, out)
        if page == "development":
            look.stages(d)
        if page in ("about", "privacy", "partner"):
            look.contents(d)
        if page != "home":
            if page == "graphics":
                sharing.index(d, out)
            if page == "graphic":
                sharing.page(d, path.parent.name, out)
            if page == "research":
                sharing.views(d)
            look.maps(d, page)
            look.hero(d, page, out)
            d.head.append(node(f'<link rel="stylesheet" href="{ASSET}look.css?v={VERSION}">'))
        if page == "home":
            d.head.append(node(f'<link rel="stylesheet" href="{ASSET}records.css?v={VERSION}">'))
            d.head.append(node(f'<link rel="stylesheet" href="{ASSET}home.css?v={VERSION}">'))
            d.head.append(node(f'<script src="{ASSET}records.js?v={VERSION}" defer></script>'))
        next_market.install(d, d.select_one("#newsletters") if page == "home" else d.select("main > section")[-1] if page == "letters" else None)
        if page == "home":
            phone.install(d)
        address = "/" + path.relative_to(out).as_posix().removesuffix("index.html")
        reader_edition.mark_section(d, address)
        sharing.script(d, VERSION)
        stamp_assets(d)
        path.write_text(str(d), encoding="utf-8")


def stamp_assets(doc):
    """One version on every shared file, so a release never mixes old and new code in a reader's cache."""
    for tag, key in [("script", "src"), ("link", "href")]:
        for item in doc.select(f"{tag}[{key}]"):
            url = item[key].partition("?")[0]
            if url.endswith((".js", ".css")) and (url.startswith(ASSET) or url in ("/app.js", "/signals.js", "/styles.css") or url.startswith("/nearby/")):
                item[key] = url + "?v=" + VERSION
