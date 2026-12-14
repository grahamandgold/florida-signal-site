"""Unify the research entry points after the approved reader is rendered."""

from pathlib import Path

from bs4 import BeautifulSoup as Soup

OLD = "/fort-lauderdale/graphics/"
NEW = "/research/"
ASSETS = "/assets/site-20261129/"


def navigation(doc):
    # The old rotating promo points at seven prior embeds. Retain those URLs
    # for external readers, but send new visitors to the neighborhood analysis.
    for item in doc.select("[data-dod-link]"):
        item.attrs.pop("data-dod-link", None)
        item["href"] = NEW + "#neighborhoods"
        if item.select_one("img"):
            item.decompose()
        else:
            item.clear()
            item.append(
                Soup(
                    "<span>Research</span><strong>Neighborhoods</strong><small>Compare local filings and transfers →</small>",
                    "html.parser",
                )
            )
    for item in doc.select(".graphic-desk-cta"):
        item.select_one("p").string = "Florida Signal Research"
        item.select_one("h3").string = "Where are homes changing hands?"
        item.select_one("a").string = "Compare neighborhoods →"
    for a in doc.select("a[href]"):
        if a.get("href", "").startswith(OLD) and "?embed=" not in a["href"]:
            a["href"] = NEW + a["href"][len(OLD) :]
        if a.get("href") == NEW or "Data Room" in a.get_text():
            for text in list(a.find_all(string=True)):
                if "Data Room" in text:
                    text.replace_with(
                        text.replace("the Data Room", "Research").replace(
                            "Data Room", "Research"
                        )
                    )
        if a.get_text(strip=True) == "Research desk":
            a.string = "Fort Lauderdale"
    for nav in doc.select("#ed-menu nav,.fs-research-nav,.ed-pages,footer nav"):
        seen = set()
        for link in nav.select("a[href]"):
            if link["href"] == NEW and NEW in seen:
                link.decompose()
            else:
                seen.add(link["href"])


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
            value = "Compare Fort Lauderdale neighborhoods, look up Broward parcels and explore permit applications, deeds and planning requests."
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
    ).string = "Open the full field map →"
    doc.main.clear()
    doc.main.append(
        Soup(Path(__file__).with_name("research.html").read_text(), "html.parser")
    )
    doc.select_one("#ra-live").replace_with(live)
    link = doc.select_one("#ra-related a")
    if not (out / link["href"].strip("/") / "index.html").is_file():
        link.decompose()
    doc.head.append(doc.new_tag("link", rel="stylesheet", href=ASSETS + "atlas.css?v=20261213d"))
    app = doc.select_one('script[src^="/app.js"]')
    app["src"] = "/app.js?v=20261213d"
    app.insert_before(doc.new_tag("script", src=ASSETS + "atlas.js?v=20261213d", defer=""))
    app.insert_after(doc.new_tag("script", src=ASSETS + "parcels.js?v=20261213d", defer=""))
    pages[path] = (doc, "research")
    for d, key in pages.values():
        if key in ("field", "desk", "research"):
            d.head.append(d.new_tag("link", rel="stylesheet", href=ASSETS + "neighborhood-names.css?v=20261213d"))
        if key == "map" and (frame := d.select_one("#live-map")):
            frame.parent.insert_before(
                Soup(
                    toggle.replace("data-lines", "data-record-lines").replace(
                        "checked", "checked disabled"
                    ),
                    "html.parser",
                )
            )
        if key in ("field", "desk"):
            mount = d.select_one(
                ".live-map-stage__head" if key == "field" else "#home-map"
            )
            if mount:
                label = Soup(toggle, "html.parser")
                if key == "field":
                    mount.append(label)
                else:
                    mount.parent.insert_before(label)
            script = d.select_one('script[src^="/app.js"]')
            if script:
                script["src"] = "/app.js?v=20261213d"
        navigation(d)
    home = out / "index.html"
    front = Soup(home.read_text(), "html.parser")
    navigation(front)
    bar = front.select_one(".ed-map-tools")
    if bar:
        bar.insert_after(
            Soup(
                toggle.replace("data-lines", "data-frame-lines").replace(
                    "checked", "checked disabled"
                ),
                "html.parser",
            )
        )
    home.write_text(str(front))
