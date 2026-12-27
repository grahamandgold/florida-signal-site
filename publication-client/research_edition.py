"""Unify the research entry points after the approved reader is rendered."""

import json
from datetime import date
from html import escape as E
from pathlib import Path

from bs4 import BeautifulSoup as Soup

import audiences
import findings
import research_data as D

OLD = "/fort-lauderdale/graphics/"
NEW = "/research/"
ASSETS = "/assets/site-20261129/"
TITLE = "Florida Signal Intelligence | Broward property and development research"


def navigation(doc):
    # Old links to the Data Room open the same section of Research. Embeds keep their own address.
    for a in doc.select("a[href]"):
        if a["href"].startswith(OLD) and "?embed=" not in a["href"]:
            a["href"] = NEW + a["href"][len(OLD):]


def fill(doc, out):
    """Every number, name and date on Research, from the shared findings. A finding with no records drops off the page."""
    views = audiences.load()
    doc.select_one("#ra-profiles").string = json.dumps({k: {f: v[f] for f in ("label", "layer", "promise", "why", "also") if f in v} for k, v in views.items()}, ensure_ascii=False, separators=(",", ":"))
    for key, view in views.items():
        doc.select_one("#ra-view").append(Soup(f'<option value="{key}">{E(view["label"])}</option>', "html.parser"))
    data = json.loads((out / D.FILE).read_text())
    single = json.loads((out / D.RECORD_FILE).read_text())
    found = findings.index(json.loads((out / findings.FILE).read_text()))
    day = date.fromisoformat
    through = D.ap(day(data["through"]))
    for slot in doc.select("[data-research-through]"):
        slot.string = through
    doc.select_one("#ra-method-dates").string = f"They run from {D.ap(day(data['from']))} through {through}, the last full day collected."
    lead = found["applications.build.90"]
    doc.select_one("#ra-dates").string = D.dates(day(lead["from"]), day(lead["through"]))
    doc.select_one("#ra-finding").string = lead["headline"]
    doc.select_one("#ra-change").string = f"Citywide applications: {lead['applications']:,}. {lead['change']}"
    fixed = data["fixed"]
    for node in doc.select("[data-plans-through]"):
        node.string = D.ap(day(fixed["plans"]["through"]))
    for slot in doc.select("[data-fixed]"):
        part = fixed[slot["data-fixed"]]
        slot.string = (D.ap(day(part["from"])) + " through " if part.get("from") else "") + D.ap(day(part["through"]))
    for card in doc.select("[data-finding]"):
        f = found.get(card["data-finding"])
        if not f:
            card.decompose()
            continue
        plans = f["id"] == "planning.vacant"
        card.select_one(".ra-tag").string = f"{f['area'] if plans else 'Citywide'}, {f['period']}"
        card.select_one("[data-finding-head]").string = f["headline"].rstrip(".")
        card.select_one("[data-finding-text]").string = f["detail"]
        card.button["data-place"] = f["area"]
        blocks = card.select_one(".ra-blocks")
        if blocks and f["vacant"] > 77:
            blocks.decompose()
        elif blocks:
            blocks.append(Soup("".join(f'<i style="background:{"#ffcf78" if i < f["on_vacant"] else "#29516a"}"></i>' for i in range(f["vacant"])), "html.parser"))
        stack = card.select_one(".ra-stack")
        if stack:
            see = card.select_one("[data-records]")
            see["data-records"] = json.dumps({"layer": "impact", "from": f["from"], "to": f["through"], "applications": f["mention"], "addresses": f["addresses"], **({"sample": True} if (Path(out) / ASSETS.strip("/") / "impact-newest.json").exists() else {})})
            see.string = f"See the {f['mention']:,} applications"
            stack.append(Soup(f'<span style="--w:100%">{f["described"]:,} window and door applications with a description</span><span style="--w:{100 * f["mention"] / f["described"]:.0f}%">{f["mention"]:,} mention impact</span>', "html.parser"))
    timelines(doc, single.get("timelines") or [])


def timelines(doc, pairs):
    slot = doc.select_one("[data-timelines]")
    if not pairs:
        doc.select_one("#ra-sequence").decompose()
        return
    work = {"demo": ("Demolition", "demolition"), "build": ("Construction", "new construction")}
    where = [D.short(p["area"]) for p in pairs if p["area"]]
    place = f" in {findings.names(sorted(set(where)))}" if len(where) == len(pairs) else ""
    if len(pairs) == 1:
        slot.string = f"One address{place} had both kinds of applications in the last 180 days. This is an individual case, not a pattern."
        doc.select_one("#ra-sequence summary").string = "One filing timeline, start to finish"
    else:
        slot.string = f"Two addresses{place} had both kinds of applications in the last 180 days. The order differed. These are individual cases, not a pattern."
    tracks = []
    for p in pairs:
        order = [p["first"], "build" if p["first"] == "demo" else "demo"]
        events = "".join(f"<p>{D.ap(date.fromisoformat(p[k][0]))}: {work[k][1]}<code>{E(p[k][1])}</code></p>" for k in order)
        tracks.append(f'<div class="ra-track"><b>{work[p["first"]][0]} filed first, {p["days"]} {"day" if p["days"] == 1 else "days"} apart</b><div class="ra-events">{events}</div></div>')
    slot.insert_after(Soup("".join(tracks), "html.parser"))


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
    small.string = "The newest 700 filings with a location."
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
    fill(doc, out)
    doc.select_one("#ra-live").replace_with(live)
    link = doc.select_one("#ra-related a")
    if not (out / link["href"].strip("/") / "index.html").is_file():
        link.decompose()
    doc.head.append(doc.new_tag("link", rel="stylesheet", href=ASSETS + "atlas.css"))
    doc.head.append(doc.new_tag("link", rel="stylesheet", href=ASSETS + "records.css"))
    app = doc.select_one('script[src^="/app.js"]')
    app["src"] = "/app.js"
    app.insert_before(doc.new_tag("script", src=ASSETS + "research-data.js", defer=""))
    app.insert_before(doc.new_tag("script", src=ASSETS + "records.js", defer=""))
    app.insert_before(doc.new_tag("script", src=ASSETS + "atlas.js", defer=""))
    # Which published story, if any, names a county lot. Only the signed feed can add one.
    doc.select_one("#ra-related")["data-stories"] = json.dumps(stories or {}, separators=(",", ":"))
    app.insert_after(doc.new_tag("script", src=ASSETS + "parcels.js", defer=""))
    app.insert_after(doc.new_tag("script", src=ASSETS + "property.js", defer=""))
    app.insert_after(doc.new_tag("script", src=ASSETS + "address.js", defer=""))
    pages[path] = (doc, "research")
    for d, key in pages.values():
        if key in ("field", "research"):
            d.head.append(d.new_tag("link", rel="stylesheet", href=ASSETS + "neighborhood-names.css"))
        if key == "field":
            d.select_one(".live-map-stage__head").append(Soup(toggle, "html.parser"))
        navigation(d)
