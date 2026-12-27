"""Unify the research entry points after the approved reader is rendered."""

from pathlib import Path

from bs4 import BeautifulSoup as Soup

OLD = "/fort-lauderdale/graphics/"
NEW = "/research/"
ASSETS = "/assets/site-20261129/"


def navigation(doc):
    # Old links to the Data Room open the same section of Research. Embeds keep their own address.
    for a in doc.select("a[href]"):
        if a["href"].startswith(OLD) and "?embed=" not in a["href"]:
            a["href"] = NEW + a["href"][len(OLD):]


def build(out, pages):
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
    legacy.title.string = "Research | Florida Signal"
    legacy.h1.string = "Research"
    doc.title.string = "Research | Florida Signal"
    doc.select_one("link[rel=canonical]")["href"] = (
        "https://thefloridasignal.com/research/"
    )
    for meta in doc.select("meta[content]"):
        value = meta["content"]
        if "description" in (meta.get("name") or meta.get("property") or ""):
            value = "Compare Fort Lauderdale neighborhoods by permits and plans, look up Broward County parcels and see filing trends."
        meta["content"] = value.replace(OLD, NEW).replace("Data Room", "Research")
    for item in doc.select(".live-bar"):
        item.decompose()
    live = doc.select_one("#data-room-live-map").extract()
    toggle = '<label class="fs-lines"><input type="checkbox" checked data-lines> Neighborhood lines <small>Fort Lauderdale</small></label>'
    live.select_one(".data-room-map-stage__head").append(Soup(toggle, "html.parser"))
    live.h2.string = "Permit heat"
    live.select_one(
        ".data-room-map-panel p:not(.eyebrow)"
    ).string = (
        "Sample of up to 700 recent applications. Choose a pin to inspect a record."
    )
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
    app.insert_before(doc.new_tag("script", src=ASSETS + "atlas.js", defer=""))
    app.insert_after(doc.new_tag("script", src=ASSETS + "parcels.js", defer=""))
    pages[path] = (doc, "research")
    for d, key in pages.values():
        if key in ("field", "research"):
            d.head.append(d.new_tag("link", rel="stylesheet", href=ASSETS + "neighborhood-names.css"))
        if key == "field":
            d.select_one(".live-map-stage__head").append(Soup(toggle, "html.parser"))
        navigation(d)
