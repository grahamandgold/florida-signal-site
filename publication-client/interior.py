"""Interior layouts for the final signed site. Content is taken from the verified build."""

import json
from datetime import date
from html import escape
from pathlib import Path

import markets
import research_edition
from bs4 import BeautifulSoup

ASSET = "/assets/site-20261129/"
COAST = "/assets/photos/fort-lauderdale-barrier-island-skyline-adobe-257427799.jpg"
WATER = "/assets/photos/hero-waterfront-neighborhoods.jpg"
TOWERS = "/assets/photos/las-olas-financial-district-towers-adobe-1935934410.jpg"
BUILD = "/assets/photos/hero-construction-watch.jpg"
STREET = "/assets/photos/las-olas-boulevard-street-scene-adobe-861811982.jpg"
SKY = "/assets/photos/fort-lauderdale-skyline-panorama-adobe-125666941.jpg"

# Filenames for the specific public shells. Never modify a feed, email, asset or redirect.
DESKS = {
    "fort-lauderdale/": ("desk", "Fort Lauderdale"),
    "fort-lauderdale/graphics/": ("room", "Data Room"),
    "fort-lauderdale/neighborhoods/": ("field", "Field map"),
    "fort-lauderdale/method/": ("method", "Sources & method"),
    "fort-lauderdale/storm/": ("storm", "Storm watch"),
    "fort-lauderdale/meetings/": ("civic", "Meetings & agendas"),
    "fort-lauderdale/broward-record/": ("property", "Property records"),
    "fort-lauderdale/briefs/": ("briefs", "Local reporting"),
    "fort-lauderdale/brand/": ("brand", "Brand guide"),
    "templates/city-coming-soon.html": ("soon", None),
}
PAGES = {
    "news/": "news",
    "about/": "about",
    "privacy/": "privacy",
    "map/": "map",
    "newsletters/": "letters",
    "newsletters/condo-watch/": "condo",
    "newsletters/development-watch/": "development",
    "search/": "search",
    "nearby/": "nearby",
    "research/": "research",
    "meetings/": "calendar",
    "404.html": "missing",
}
# These additions are visual treatments for individual approved revisions only.
# An edited story loses its treatment automatically, including the numeric display.
MEASURES = {
    "fsa_01M8Q3HK19Y7TYN330BRJWVCHX": ("$8.44M", "shuttle proposal"),
    "fsa_01M8Q51CJ2D1DDRVZ16M1WSW1T": ("$1.1M", "repair application"),
    "fsa_01M8Q3HK19WYTZ4AD4VX80XHFE": ("$27M", "housing plan"),
    "fsa_01M8Q3HK18Q23Q97F0M8QMGS3W": ("Broward", "data centers"),
    "fsa_01M8Q3HK19XBCHBGEN0TDQ9HBK": ("$25.7M", "proposed contract"),
    "fsa_01M8Q3HK18GMQAD7HWKZPTG1AK": ("300+", "flood requests"),
    "fsa_01M8Q3HK18J09H0RJ6XJD7QEGQ": ("19", "permit filings"),
    "fsa_01M8Q3HK18QANC23FXDGT9NNG3": ("$300K", "proposed grants"),
    "fsa_01M8Q3HK18W9CH4PAW60PPPR82": ("$8.4M", "loan"),
    "fsa_01M8Q3HK18H406JYF4WAAD3T28": ("6 acres", "rezoning proposal"),
    "fsa_01M8Q3HK18YE73423CDV6G6YF7": ("345", "proposed homes"),
    "fsa_01M8Q3HK18Y6HKSVFWWPVEMTA3": ("38", "proposed homes"),
    "fsa_01M8Q51CJ2B3YD8AHBH3DCPRV1": ("$690K", "proposed grants"),
}


def node(markup):
    return BeautifulSoup(markup, "html.parser").find()


def photo(path, cls="in-photo", title="", priority=False):
    loading = 'fetchpriority="high"' if priority else 'loading="lazy"'
    return node(
        f'<div class="{cls}"><img src="{escape(path)}" alt="{escape(title)}" {loading} decoding="async"></div>'
    )


def attach_intro(doc, path, alt):
    box = doc.select_one(".page-intro, .research-lead")
    if not box:
        return
    text = doc.new_tag("div", attrs={"class": "in-intro-text"})
    for part in list(box.contents):
        text.append(part.extract())
    box.append(text)
    box["class"].append("in-split")
    box.append(photo(path, title=alt, priority=True))


def contents(doc, target):
    """Keep the whole text available without opening accordions."""
    parent = doc.select_one(target)
    if not parent:
        return
    headings = parent.select("h2")
    if len(headings) < 2:
        return
    nav = node('<nav class="in-contents" aria-label="On this page"><strong>On this page</strong></nav>')
    for idx, heading in enumerate(headings):
        if not heading.has_attr("id"):
            heading["id"] = "section-" + str(idx + 1)
        link = doc.new_tag("a", href="#" + heading["id"])
        link.string = heading.get_text(" ", strip=True)
        nav.append(link)
    parent.insert_before(nav)


# Two published addresses have first-party locator maps. Keep a new revision
# or a future editorial photo in control of its own imagery.
LOCATORS = {
    "fsa_01M8Q51CJ2D1DDRVZ16M1WSW1T": ("n-ocean-2001.jpg", "2001 N. Ocean Blvd."),
    "fsa_01M8Q3HK18YE73423CDV6G6YF7": ("6000-n-federal-locator.jpg", "6000 N. Federal Highway"),
}
OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'


def story(doc, metric, locator):
    article = doc.select_one("main article")
    meta = article.select_one("p.meta")
    if not meta:
        return
    article.insert_before(node('<a class="in-back" href="/news/">← All reporting</a>'))
    # Add context outside the signed article copy. Do not change source, author or time.
    if locator and not article.select_one("figure"):
        file, caption = locator
        meta.insert_after(
            node(
                f'<figure class="in-locator"><img src="{ASSET}{file}" alt="Location of {caption} in Fort Lauderdale"/><figcaption>{caption} · Map {OSM}</figcaption></figure>'
            )
        )
    elif metric and not article.select_one("figure"):
        value, desc = metric
        article["class"] = article.get("class", []) + ["in-quantified"]
        meta.insert_after(
            node(
                f'<div class="in-fact" aria-hidden="true"><strong>{value}</strong><span>{desc}</span></div>'
            )
        )
    # Lead art belongs with the headline, ahead of a long summary on phones.
    lead = article.select_one("figure.in-locator, figure.ed-feature-pic")
    if lead:
        article.h1.insert_after(lead.extract())
    sources = article.select_one(".source-trail")
    if sources:
        sources["id"] = sources.get("id", "sources")
        meta.append(node(f'<a class="in-source-link" href="#{sources["id"]}">View sources ↓</a>'))


def news(doc, art):
    locators = {ASSET + file for file, _ in LOCATORS.values()}
    if any(src in locators for src, _ in art.values()):
        listing = doc.select_one("main .story-list")
        listing.insert_after(node(f'<p class="section-note in-credit">Locator maps {OSM}</p>'))
    for row in doc.select("main .story-list article"):
        link = row.select_one("h3 a")
        if not link:
            continue
        src, metric = art.get(link.get("href"), (None, None))
        if src:
            thumb = photo(src, "in-thumb")
        elif metric:
            thumb = node(
                f'<div class="in-thumb in-metric" aria-hidden="true"><strong>{metric[0]}</strong><span>{metric[1]}</span></div>'
            )
        else:
            continue
        row.insert(0, thumb)
        row["class"].append("in-illustrated")


def magazine(doc, page):
    if page == "letters":
        doc.select_one(".page-intro h1").string = "Newsletters"
        doc.select_one(".page-intro .eyebrow").string = "Florida Signal"
        doc.select_one(
            ".page-intro .dek"
        ).string = "Weekly reporting and professional research, delivered by email."
        doc.select_one(".edition-paper").replace_with(
            photo(COAST, title="The Fort Lauderdale waterfront", priority=True)
        )
        paid = doc.select_one(".preapp-watch")
        paid.insert(
            0,
            photo(
                ASSET + "planning-requests-2026-12-11.jpg",
                title="Planning requests mapped in Fort Lauderdale, Jan. 1–Dec. 11, 2026",
            ),
        )
        paid.select_one(".in-photo").append(
            node(
                '<small>Planning sample · Dec. 11, 2026 · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a></small>'
            )
        )
        for card, path in zip(doc.select(".product-grid article"), (TOWERS, BUILD)):
            card.insert(0, photo(path))
    if page in ("about", "privacy", "method"):
        contents(doc, ".reading, .public-method")
    if page == "calendar":
        for item in doc.select("[data-calendar-item][data-date]"):
            try:
                day = date.fromisoformat(item["data-date"])
            except ValueError:
                continue
            item.insert(0, node(f'<div class="in-date" aria-hidden="true">{day:%b}<b>{day.day}</b></div>'))
    if page == "search":
        doc.select_one("h1").string = "Search the records"
        doc.select_one(".page-intro").append(node('<a class="text-link" href="/nearby/">Explore nearby deeds, plans and more →</a>'))
        doc.select_one(".page-intro .eyebrow").string = "Fort Lauderdale"
    if page == "map":
        dlink = doc.select_one(".map-frame ~ a.text-link")
        dlink.string = "Open the full field map ↗"
        dlink.insert_after(node('<a class="text-link in-nearby" href="/nearby/">What’s nearby? →</a>'))
        doc.select_one("#live-map")["src"] = doc.select_one("#live-map")["src"].partition("#")[0]
        doc.select_one("h1").string = "Records map"
    if page == "news":
        doc.select_one("h1").string = "News & intelligence"
        doc.select_one(".page-intro .eyebrow").string = "Broward County"
    if page == "calendar":
        doc.select_one("h1").string = "Public meetings"
        doc.select_one(".page-intro .eyebrow").string = "Fort Lauderdale"
    if page == "research":
        for frame in doc.select(".research-map-feature iframe"):
            frame["id"] = "in-research-map"
        doc.select_one("h1").string = "Broward research"
        doc.select_one(".research-lead .eyebrow").string = "Data & maps"
    art = {
        "news": (SKY, "Fort Lauderdale skyline"),
        "about": (STREET, "Las Olas Boulevard in Fort Lauderdale"),
        "search": (WATER, "Waterfront neighborhoods in Fort Lauderdale"),
        "condo": (TOWERS, "Las Olas financial district"),
        "development": (BUILD, "Construction in Fort Lauderdale"),
        "missing": (WATER, ""),
        "calendar": (STREET, "Las Olas Boulevard"),
        "research": (COAST, "Fort Lauderdale and the barrier island"),
        "briefs": (SKY, "Fort Lauderdale skyline"),
    }
    if page in art:
        attach_intro(doc, *art[page])


def prepare(out, feed, archive, shell, coverage):
    out = Path(out)
    pics = {}
    pages = {}
    for a in feed["articles"]:
        url = a["canonical_path"]
        k = a["article_id"]
        path = out / url.strip("/") / "index.html"
        d = BeautifulSoup(path.read_text(), "html.parser")
        img = d.select_one("main article figure img")
        metric = MEASURES.get(k) if archive.get(k) == a["revision_id"] else None
        src = img.get("src") if img else None
        locator = LOCATORS.get(k) if archive.get(k) == a["revision_id"] else None
        if not src and locator:
            src = ASSET + locator[0]
        elif not src and k == "fsa_01M8Q51CJ2B3YD8AHBH3DCPRV1" and metric:
            src = COAST
        # Future reports with no lead art can show the size of their source trail.
        # This count comes from the same links displayed to readers.
        links = len(d.select("article .source-trail li a"))
        count = (str(links), "source link" if links == 1 else "source links") if links else None
        pics[url] = (src, metric or count)
        story(d, metric, locator)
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
            # The drawer keeps tools reachable when their tab is outside the phone viewport.
            nav = d.select_one(".fs-research-nav")
            if nav:
                menu = d.select_one("#ed-menu nav")
                links = {a["href"] for a in menu.select("a[href]")}
                for item in nav.select(".shell > a[href]"):
                    if item["href"] not in links:
                        text = item.get_text(strip=True)
                        label = {"Map": "Field map", "Meetings": "Agendas & hearings"}.get(text, text)
                        entry = d.new_tag("a", href=item["href"])
                        entry.string = label
                        menu.append(entry)
            for bar in d.select(".live-bar"):
                d.select_one(".fs-research-nav").insert_after(bar.extract())
            if page in ("field", "desk", "room", "storm", "civic") and d.select_one(
                'script[src^="/app.js"]'
            ):
                anchors = [[c["name"], c["lat"], c["lon"]] for c in markets.home_market(coverage)["cities"]]
                js = d.new_tag("script", src=ASSET + "inside-maps.js")
                js["data-anchors"] = json.dumps(anchors, separators=(",", ":"))
                d.select_one('script[src^="/app.js"]').insert_before(js)
            sub = d.select_one(".ed-sub")
            # These legacy tools have a separate embedded signup implementation.
            sub.replace_with(node('<a class="ed-sub" href="/newsletters/">Get the Lede</a>'))
            if title and d.h1:
                d.h1.string = title
            if page == "room":
                d.select_one(".data-room-intro .eyebrow").string = "Fort Lauderdale"
                d.select_one(
                    ".data-room-intro h1 + p"
                ).string = "Explore applications, property records and activity by neighborhood."
                d.select_one(".data-room-map-stage__head h2").string = "Permit applications"
                d.select_one(".data-room-map-panel h3").string = "Where filings cluster"
            if page == "field":
                d.select_one(".live-map-stage__head .eyebrow").string = "Fort Lauderdale"
            if page in ("property", "civic"):
                hero = d.select_one(".page-hero__grid")
                copy, detail = hero.find_all("div", recursive=False)[:2]
                copy.extend(list(detail.contents))
                detail.decompose()
                hero.append(photo(WATER if page == "property" else SKY, priority=True))
        else:
            page = PAGES[rel]
        if page == "nearby":
            d.select_one(".ed-sub").replace_with(node('<a class="ed-sub" href="/newsletters/">Get the Lede</a>'))
            # Regenerate from signed public rows. A withdrawal or revision removes
            # the previous link. No inference from a street, name or distance.
            links = d.select_one("#nb-reporting")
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
        if page == "news":
            news(d, pics)
        if page == "desk":
            d.select_one("#activity-chart")["role"] = "group"
            d.select_one(".hero .eyebrow").string = "Broward County research desk"
            d.select_one(
                ".hero__dek"
            ).string = "Trace permits, property records and public meetings across Fort Lauderdale."
            d.select_one("#hero-zip")["placeholder"] = "ZIP code"
            d.select_one(".mobile-field-test__trigger small").string = "Field map"
            d.select_one(".mobile-field-test__trigger strong").string = "Find records near me"
            mobile = d.select_one(".mobile-live-rail")
            if mobile:
                d.select_one(".hero").insert_after(mobile.extract())
        if page == "field":
            d.select_one(".live-map-stage__head").append(node('<a class="text-link in-nearby" href="/nearby/">What’s nearby? →</a>'))
            d.select_one(
                ".live-map-stage__head p:not(.eyebrow)"
            ).string = "Explore records by neighborhood, ZIP code or district."
        if page == "room":
            d.select_one(".data-room-map-stage__head .eyebrow").decompose()
            d.select_one(
                ".data-room-map-panel p:not(.eyebrow)"
            ).string = (
                "Choose a point to see the filing. Switch to heat to compare activity across the city."
            )
            d.select_one(".data-room-map-panel .eyebrow").string = "Map tools"
        if page in ("property", "civic", "storm", "brand"):
            d.select_one(".page-hero .eyebrow").string = {
                "property": "Broward County",
                "civic": "Fort Lauderdale",
                "storm": "Atlantic basin",
                "brand": "Florida Signal",
            }[page]

        magazine(d, page)
        pages[path] = (d, page)
    research_edition.build(out, pages)
    for path, (d, page) in pages.items():
        d.body["data-inside"] = page
        d.head.append(node(f'<link rel="stylesheet" href="{ASSET}inside.css">'))
        for link in d.select(".ed-pages a, #ed-menu nav a, .fs-research-nav a"):
            if link.get("href") == "/" + path.relative_to(out).as_posix().removesuffix("index.html"):
                link["aria-current"] = "page"
        path.write_text(str(d), encoding="utf-8")
