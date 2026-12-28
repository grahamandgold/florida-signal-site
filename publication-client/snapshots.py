"""Homepage previews of the research tools, drawn from the same records the tools read.

Every picture is made at build time from research-data.json, the neighborhood shapes or a reviewed aerial.
Dates and counts come from the file, so nothing here needs editing when the numbers move.
"""
import json
import math
import re
from datetime import date, timedelta
from html import escape as E
from pathlib import Path
from urllib.parse import quote

from bs4 import BeautifulSoup

import audiences
import findings
import front_page
import front_sections
import meeting_snapshot
import research_data as D
import story_visuals

ASSETS = 'assets/site-20261129/'
OUT = ASSETS + 'snapshots/'
RAMP = ['#25465c', '#285777', '#1b7896', '#1eabae', '#62e5cf']  # Same steps as the Research map.
SHORT = D.SHORT
dates = D.dates


def windows(data, days):
    return D.window(data, days)


def svg(box, body, extra=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}" width="640" height="400" preserveAspectRatio="xMidYMid slice"><rect x="-9999" y="-9999" width="30000" height="30000" fill="#0a2134"/>{extra}{body}</svg>\n'


def shapes(root):
    return {r['official']: r['path'] for r in json.loads((root / ASSETS / 'atlas-20261212.json').read_text())}


def basemap(root, box, detail=True):
    """The county base map, cut down to the shapes that touch the frame. Wide views leave out side streets and ponds."""
    x, y, w, h = box
    out = []
    for tag in re.findall(r'<path[^>]*>', (root / ASSETS / 'broward.svg').read_text()):
        d = re.search(r' d="([^"]*)"', tag)[1]
        if not detail and 'stroke-width="3"' in tag:
            continue
        size = 0 if detail or 'stroke' in tag else 60
        keep = []
        for part in re.findall(r'M[^M]*', d):
            n = [float(v) for v in re.findall(r'-?\d+(?:\.\d+)?', part)]
            if n and min(n[::2]) <= x + w and max(n[::2]) >= x and min(n[1::2]) <= y + h and max(n[1::2]) >= y \
                    and max(max(n[::2]) - min(n[::2]), max(n[1::2]) - min(n[1::2])) >= size:
                keep.append(part)
        if keep:
            out.append(tag.replace(d, ''.join(keep)))
    return ''.join(t if t.endswith('/>') else t[:-1] + '/>' for t in out)


WIDE = (2880, 1830, 1600, 1000)


def neighborhoods(root, data, counts, top, named=()):
    """The city by neighborhood. `named` adds the leaders' names, for a picture that stands by itself."""
    paths = shapes(root)
    body = ''.join(f'<path d="{paths[name]}" fill="{RAMP[0 if not counts.get(i) else math.ceil(counts[i] / top * 4)]}"/>' for i, name in enumerate(data['areas']))
    lead = ''.join(f'<path d="{paths[data["areas"][i]]}" fill="none" stroke="#ffcf70" stroke-width="16"/>' for i, n in counts.items() if n == top)
    return svg(' '.join(map(str, WIDE)), f'{basemap(root, WIDE, False)}<g stroke="#091b2e" stroke-width="5" fill-rule="evenodd" fill-opacity=".94">{body}</g>{lead}{labels(data, counts, top, named)}')


def labels(data, counts, top, rows):
    """Name up to three neighborhoods that lead, each beside its own shape."""
    spots, out, used = {r['official']: r for r in rows}, [], []
    lead = [i for i, n in counts.items() if n == top]
    for i in lead if rows and len(lead) < 4 else []:
        r = spots.get(data['areas'][i])
        if not r:
            continue
        text = f"{r['name']}  {top:,}"
        w = 21.5 * len(text) + 44
        x = r['x'] + 70 if r['x'] + 70 + w < WIDE[0] + WIDE[2] - 20 else r['x'] - 70 - w
        if any(abs(y - r['y']) < 74 for y in used):
            continue
        used.append(r['y'])
        out.append(f'<path d="M{r["x"]} {r["y"]}H{x if x > r["x"] else x + w:.0f}" stroke="#ffcf70" stroke-width="4"/><circle cx="{r["x"]}" cy="{r["y"]}" r="10" fill="#ffcf70"/><rect x="{x:.0f}" y="{r["y"] - 33}" width="{w:.0f}" height="66" rx="8" fill="#061524" stroke="#ffcf70" stroke-width="3"/>'
                   f'<text x="{x + w / 2:.0f}" y="{r["y"] + 13}" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="38" fill="#ffe2a6">{E(text)}</text>')
    return ''.join(out)


def heat(root, data):
    """Density of the last week's located filings, in the field map's heat colors."""
    x0, y0, w, h = WIDE
    cell, reach = 32, 52
    grid = {}
    for x, y, n in data['week']:
        for cx in range(int((x - x0 - 3 * reach) // cell), int((x - x0 + 3 * reach) // cell) + 1):
            for cy in range(int((y - y0 - 3 * reach) // cell), int((y - y0 + 3 * reach) // cell) + 1):
                if -2 <= cx <= w / cell + 1 and -2 <= cy <= h / cell + 1:
                    d = math.hypot(x0 + (cx + .5) * cell - x, y0 + (cy + .5) * cell - y)
                    grid[cx, cy] = grid.get((cx, cy), 0) + n * math.exp(-d * d / (2 * reach * reach))
    peak = max(grid.values(), default=1)
    layers = []
    for floor, color, alpha in ((.1, '#7ce8d3', .42), (.24, '#c9dd72', .6), (.4, '#ffcf4a', .78), (.62, '#ff6d3a', .9), (.84, '#c8322a', .95)):
        cells = ''.join(f'M{x0 + cx * cell} {y0 + cy * cell}h{cell}v{cell}h-{cell}z' for (cx, cy), v in sorted(grid.items()) if v / peak >= floor)
        layers.append(f'<path d="{cells}" fill="{color}" fill-opacity="{alpha}"/>')
    lines = f'<path d="{"".join(shapes(root).values())}" fill="none" stroke="#62e5cf" stroke-opacity=".3" stroke-width="4"/>'
    blur = '<defs><filter id="b" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="17"/></filter></defs>'
    return svg(' '.join(map(str, WIDE)), basemap(root, WIDE, False) + f'<g filter="url(#b)">{"".join(layers)}</g>' + lines, blur)


def nearby(root, data, view):
    """One mile around a published story's location, as the Nearby tool draws it."""
    x, y = D.project(view['lon'], view['lat'])
    mile = 10000 / (69.172 * math.cos(math.radians(view['lat'])))
    found = [(a, b, n) for a, b, n in data['week'] if math.hypot(a - x, b - y) <= mile]
    ring = f'<circle cx="{x}" cy="{y}" r="{mile:.0f}" fill="#72e6dc" fill-opacity=".1" stroke="#8cffe7" stroke-width="3"/><circle cx="{x}" cy="{y}" r="{mile / 2:.0f}" fill="none" stroke="#569690" stroke-width="2" stroke-dasharray="7 7"/>'
    dots = ''.join(f'<circle cx="{a}" cy="{b}" r="{5 + min(6, n)}" fill="#29b6d8" stroke="#fff" stroke-width="1.6"/>' for a, b, n in found)
    cross = f'<path d="M{x - 13} {y}h26M{x} {y - 13}v26" stroke="#ffce85" stroke-width="6"/>'
    box = (x - mile * 1.76, y - mile * 1.1, mile * 3.52, mile * 2.2)
    return svg(' '.join(f'{v:.0f}' for v in box), basemap(root, box) + ring + dots + cross), sum(n for *_, n in found)


def outline(view, geo, lots):
    """County parcel lines placed on a reviewed 1200 by 660 aerial, from its center and zoom."""
    scale = 256 * 2 ** view['z']

    def point(lon, lat):
        s = math.sin(math.radians(lat))
        return (lon + 180) / 360 * scale, (.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * scale
    cx, cy = point(view['lon'], view['lat'])
    out = []
    for f, color in zip([g for g in geo['features'] if g['properties']['FOLIO'] in lots], ['#ffcf4a', '#6affed']):
        pts = [(x - cx + 600, y - cy + 330) for x, y in (point(*p) for p in f['geometry']['coordinates'][0])]
        d = 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in pts) + 'Z'
        out.append((d, color, sum(x for x, _ in pts[:-1]) / len(pts[:-1]), sum(y for _, y in pts[:-1]) / len(pts[:-1]), lots[f['properties']['FOLIO']]))
    return out


def spotlight(root, articles):
    cfg = json.loads(Path(__file__).with_name('spotlight.json').read_text())
    article = articles.get(cfg['article'])
    view = story_visuals.VIEWS.get(cfg['image'])
    if not article or article['revision_id'] != cfg['revision'] or not view or not story_visuals.covers(view, cfg['revision']):
        return None
    lots = outline(view, json.loads((root / ASSETS / cfg['parcels']).read_text()), cfg['lots'])
    if len(lots) != len(cfg['lots']):
        return None
    lines = ''.join(f'<path d="{d}" fill="none" stroke="#061524" stroke-width="9"/><path d="{d}" fill="{c}" fill-opacity=".14" stroke="{c}" stroke-width="4"/>' for d, c, *_ in lots)
    tags = ''.join(f'<span style="left:{x / 12:.1f}%;top:{y / 6.6:.1f}%">{E(name.split()[0])}</span>' for *_, x, y, name in lots)
    when = front_page.published(article)
    return f'''<div class="wrap spot"><figure class="spot-pic"><div class="spot-view"><img src="/{ASSETS}places/{cfg['image']}.jpg"{story_visuals.smaller('/' + ASSETS + 'places/' + cfg['image'] + '.jpg')} width="1200" height="660" loading="lazy" decoding="async" alt="Aerial of two neighboring lots, outlined in gold and turquoise: {E(' and '.join(cfg['lots'].values()))}"/><svg viewBox="0 0 1200 660" aria-hidden="true">{lines}</svg>{tags}</div><figcaption>Aerial: <a href="{story_visuals.SOURCES[view['year']]}">Broward County Property Appraiser, {view['year']}</a>.</figcaption></figure>
<div><h2>{E(cfg['headline'])}</h2><p class="dek">{E(cfg['text'])}</p>
<div class="actions"><a class="btn" href="{cfg['explore']}" data-promo="spotlight">Explore the properties</a><a class="btn ghost" href="{E(article['canonical_path'], quote=True)}">Read the reporting</a></div></div></div>'''


def market(found, days=30):
    """The homepage chart, from the shared finding."""
    if not found:
        return ''
    rows = found['rows']
    top = max(max(r['applications'], r['before']) for r in rows) or 1
    day = date.fromisoformat
    bars = ''.join(f'<li><a href="/research/?layer={r["layer"]}&amp;days={days}#neighborhoods" data-promo="market" data-records="{E(json.dumps({"layer": r["layer"], "from": found["from"], "to": found["through"], "applications": r["applications"]}), quote=True)}"><b>{r["label"]}</b><span class="bar now" style="--n:{100 * r["applications"] / top:.1f}%"><i></i>{r["applications"]:,}</span><span class="bar was" style="--n:{100 * r["before"] / top:.1f}%"><i></i>{r["before"]:,}</span></a></li>' for r in rows)
    return f'''<div><h2>{found['headline']}</h2><p class="dek">Fort Lauderdale building permit applications over {days} days, next to the {days} days before. Choose a row to see the applications.</p>
<p class="bar-key"><span class="now">{dates(day(found['from']), day(found['through']))}</span><span class="was">{dates(day(found['before_from']), day(found['before_through']))}</span></p>
<ul class="bars" aria-label="Applications by type of work, this period then the one before">{bars}</ul>

<p><a class="more-link" href="/research/#today" data-promo="market">Explore filing trends</a></p></div>'''


def center(root, data, found, doc):
    """The nearby preview follows the lead story when it has a reviewed place. Otherwise it follows the busiest area."""
    lead = doc.select_one('.ed-lead[data-revision-id]')
    for slug, view in story_visuals.VIEWS.items():
        if lead and view.get('near') and story_visuals.covers(view, lead['data-revision-id']):
            return view['lat'], view['lon'], view['near'], '#view-' + slug
    busy = max((f for k, f in found.items() if k.startswith('applications.') and k.endswith('.90') and f['usable']), key=lambda f: f['applications'], default=None)
    rows = json.loads((root / ASSETS / 'atlas-20261212.json').read_text())
    row = next((r for r in rows if busy and busy['leaders'] and r['name'] == busy['leaders'][0]), rows[0])
    lon = row['x'] / 10000 - 80.5
    top, span = math.asinh(math.tan(math.radians(26.36))), math.asinh(math.tan(math.radians(26.36))) - math.asinh(math.tan(math.radians(25.92)))
    return math.degrees(math.atan(math.sinh(top - row['y'] * span / 4901))), lon, f"the middle of {row['name']}", ''


def upcoming(root):
    """Meetings already on the page, with the short date used in tight places."""
    file = root / 'meetings/calendar.json'
    rows = json.loads(file.read_text())['meetings'] if file.is_file() else []
    return [{**r, 'when': meeting_snapshot.when_label(r)} for r in rows]


def install(root, doc, articles):
    """Fill the homepage's research features. Returns the data file, for the caller's own labels."""
    root = Path(root)
    data = json.loads((root / D.FILE).read_text())
    out = root / OUT
    out.mkdir(exist_ok=True)
    frag = lambda s: BeautifulSoup(s, 'html.parser')
    found = findings.index(json.loads((root / findings.FILE).read_text()))
    lead = found['applications.build.90']
    counts = D.tally(data, 'build', *windows(data, 90))['areas']
    (out / 'neighborhoods.svg').write_text(neighborhoods(root, data, counts, lead['leader_addresses']))
    (out / 'heat.svg').write_text(heat(root, data))
    lat, lon, place, view = center(root, data, found, doc)
    picture, near = nearby(root, data, {'lat': lat, 'lon': lon})
    (out / 'nearby.svg').write_text(picture)
    week = dates(*windows(data, 7))
    lot = json.loads(Path(__file__).with_name('spotlight.json').read_text())['image']
    (out / 'property.jpg').write_bytes((root / ASSETS / 'places' / f'{lot}-lots.jpg').read_bytes())
    say = {
        'heat': f"Where {found['filings.7']['located']:,} Fort Lauderdale filings clustered, {week}.",
        'neighborhoods': lead['headline'] if lead['usable'] else 'New construction, demolition and renovation in 86 Fort Lauderdale areas.',
        'nearby': f'{near:,} {"filing" if near == 1 else "filings"} within a mile of {place}, {week}.',
    }
    for a in doc.select('[data-snapshot="nearby"]'):
        a.find_previous('a', attrs={'data-promo': 'nearby'})['href'] = '/nearby/' + view
    for key, text in say.items():
        for slot in doc.select(f'[data-snapshot="{key}"]'):
            slot.string = text
    slot = doc.select_one('[data-spotlight]')
    if slot:
        made = spotlight(root, articles)
        slot.append(frag(made)) if made else slot.decompose()
    calendar = upcoming(root)
    around = {'count': near, 'place': place, 'dates': week, 'view': view}
    views = audiences.leads(root, data, around, calendar)
    import city  # Imported here: city.py draws with this module's helpers.
    city.install(root, data, found, views, {**around, 'at': D.project(lon, lat), 'mile': 10000 / (69.172 * math.cos(math.radians(lat)))})
    slot = doc.select_one('[data-for-you]')
    if slot:
        slot.replace_with(frag(audiences.section(root, data, around, views)))
    slot = doc.select_one('[data-pulse]')
    if slot:
        made = front_sections.ticker(calendar)
        slot.replace_with(frag(made)) if made else slot.decompose()
    for name, made in (('week', lambda: front_sections.week(data, found['filings.7'], list(articles.values()))), ('scene', lambda: front_sections.scene(data, front_page.today()))):
        slot = doc.select_one(f'[data-{name}]')
        if slot:
            html = made()
            slot.replace_with(frag(html)) if html else slot.decompose()
    slot = doc.select_one('[data-activity]')
    if slot:
        made = market(found.get('market.30'))
        slot.append(frag(made)) if made else slot.decompose()
    return data
