"""Unify the research entry points after the approved reader is rendered."""

import json
from pathlib import Path

from bs4 import BeautifulSoup as Soup

OLD = "/fort-lauderdale/graphics/"
NEW = "/research/"
ASSETS = "/assets/site-20261129/"
TITLE = "Florida Signal Intelligence | Broward property and development research"


def navigation(doc):
    # Old links to the Data Room open the same section of Research. Embeds keep their own address.
    for a in doc.select("a[href]"):
        if a["href"].startswith(OLD) and "?embed=" not in a["href"]:
            a["href"] = NEW + a["href"][len(OLD):]


def build(out, pages, stories=None):
    old_path = out / OLD.strip("/") / "index.html"
    path = out / "research/index.html"
    if old_path not in pages or path not in pages:
        return
    legacy = pages[old_path][0]
    doc = Soup(str(legacy), "html.parser")
    # Existing embed codes keep the original card renderer, size and slug.
    legacy.head.insert(
        0,
        Soup(
            """<script>if(!new URLSearchParams(location.search).has('embed')){
      const ids = {'#place-lens':'#neighborhoods','#company-lens':'#parcel','#records-desk':'#property','#high-value':'#value-universe','#storm-window':'#places'};
      location.replace('/research/'+location.search+(ids[location.hash]||location.hash));
    }</script><noscript><meta http-equiv="refresh" content="0;url=/research/"></noscript>""",
            "html.parser",
        ),
    )
    legacy.select_one("link[rel=canonical]")["href"] = (
        "https://thefloridasignal.com/research/"
    )
    legacy.title.string = TITLE
    legacy.h1.string = "Florida Signal Intelligence"
    doc.title.string = TITLE
    doc.select_one("link[rel=canonical]")["href"] = (
        "https://thefloridasignal.com/research/"
    )
    for meta in doc.select("meta[content]"):
        value = meta["content"]
        if "description" in (meta.get("name") or meta.get("property") or ""):
            value = "Research Fort Lauderdale permits and neighborhoods, look up Broward County properties and see what’s being filed nearby."
        meta["content"] = value.replace(OLD, NEW).replace("Data Room", "Research")
    for item in doc.select(".live-bar"):
        item.decompose()
    live = doc.select_one("#data-room-live-map").extract()
    toggle = '<label class="fs-lines"><input type="checkbox" checked data-lines> Neighborhood lines <small>Fort Lauderdale</small></label>'
    live.select_one(".data-room-map-stage__head").append(Soup(toggle, "html.parser"))
    live.h2.string = "Construction activity by location"
    live.select_one(
        ".data-room-map-panel p:not(.eyebrow)"
    ).string = (
        "Choose a pin to see the filing, or turn on heat to see where filings cluster."
    )
    heat = live.select_one("button[data-map-overlay=heat]")
    heat.clear()
    heat.append(Soup('<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 4 4 1-2 1-5 0-8z"/></svg><span data-heat-label>Show heat map</span>', "html.parser"))
    heat["aria-pressed"] = "false"
    heat.insert_after(Soup('<label class="fs-lines ra-pins"><input type="checkbox" checked data-pins> Individual filings</label>', "html.parser"))
    small = live.select_one(".data-room-map-panel small")
    small["data-heat-note"] = ""
    small.string = "Pins show up to 700 of the most recent filings with a location."
    small.insert_before(Soup('<div class="ra-heat-key" data-heat-legend hidden><span>Fewer filings</span><i aria-hidden="true"></i><span>More</span></div>', "html.parser"))
    live.select_one(".data-room-map-panel__actions a")["href"] = (
        "/fort-lauderdale/neighborhoods/"
    )
    live.select_one(
        ".data-room-map-panel__actions a"
    ).string = "Open the field map"
    doc.main.clear()
    doc.main.append(
        Soup(Path(__file__).with_name("research.html").read_text(), "html.parser")
    )
    doc.select_one("#ra-live").replace_with(live)
    link = doc.select_one("#ra-related a")
    if not (out / link["href"].strip("/") / "index.html").is_file():
        link.decompose()
    doc.head.append(doc.new_tag("link", rel="stylesheet", href=ASSETS + "atlas.css"))
    app = doc.select_one('script[src^="/app.js"]')
    app["src"] = "/app.js"
    app.insert_before(doc.new_tag("script", src=ASSETS + "research-data.js", defer=""))
    app.insert_before(doc.new_tag("script", src=ASSETS + "atlas.js", defer=""))
    # Which published story, if any, names a county lot. Only the signed feed can add one.
    doc.select_one("#ra-related")["data-stories"] = json.dumps(stories or {}, separators=(",", ":"))
    app.insert_after(doc.new_tag("script", src=ASSETS + "parcels.js", defer=""))
    pages[path] = (doc, "research")
    for d, key in pages.values():
        if key in ("field", "research"):
            d.head.append(d.new_tag("link", rel="stylesheet", href=ASSETS + "neighborhood-names.css"))
        if key == "field":
            d.select_one(".live-map-stage__head").append(Soup(toggle, "html.parser"))
        navigation(d)
