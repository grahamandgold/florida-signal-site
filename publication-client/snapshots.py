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

from bs4 import BeautifulSoup

import front_page
import research_data as D
import story_visuals

ASSETS = 'assets/site-20261129/'
OUT = ASSETS + 'snapshots/'
RAMP = ['#25465c', '#285777', '#1b7896', '#1eabae', '#62e5cf']  # Same steps as the Research map.
SHORT = re.compile(r' (?:Residential Association|(?:Civic |Homeowners |Home Owners |Improvement |Neighborhood |Residents |Community |Townhouse |Master )?Association|HOA|Neighborhood)(?:,? Inc\.?)?$')
KINDS = {'build': 'New construction', 'demo': 'Demolition', 'alter': 'Alterations', 'pool': 'Pools and spas', 'dock': 'Docks and seawalls'}
SENTENCE = {'build': 'New construction applications', 'demo': 'Demolition applications', 'alter': 'Alteration applications', 'pool': 'Pool and spa applications', 'dock': 'Dock and seawall applications'}


def ap(day, year=False):
    return front_page.ap(day) + (f', {day.year}' if year else '')


def dates(a, b):
    return f'{ap(a, a.year != b.year)} – {ap(b, True)}'


def windows(data, days):
    end = date.fromisoformat(data['through'])
    return end - timedelta(days - 1), end


def leaders(data, layer, days):
    counts = D.tally(data, layer, *windows(data, days))['areas']
    top = max(counts.values(), default=0)
    return sorted(SHORT.sub('', data['areas'][i]).strip() for i, n in counts.items() if n == top), top, counts


def names(items):
    return items[0] if len(items) == 1 else ', '.join(items[:-1]) + ' and ' + items[-1]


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


def neighborhoods(root, data, counts, top):
    paths = shapes(root)
    body = ''.join(f'<path d="{paths[name]}" fill="{RAMP[0 if not counts.get(i) else math.ceil(counts[i] / top * 4)]}"/>' for i, name in enumerate(data['areas']))
    lead = ''.join(f'<path d="{paths[data["areas"][i]]}" fill="none" stroke="#ffcf70" stroke-width="16"/>' for i, n in counts.items() if n == top)
    return svg(' '.join(map(str, WIDE)), f'{basemap(root, WIDE, False)}<g stroke="#091b2e" stroke-width="5" fill-rule="evenodd" fill-opacity=".94">{body}</g>{lead}')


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
    if not article or article['revision_id'] != cfg['revision'] or not view or view['revision'] != cfg['revision']:
        return None
    lots = outline(view, json.loads((root / ASSETS / cfg['parcels']).read_text()), cfg['lots'])
    if len(lots) != len(cfg['lots']):
        return None
    lines = ''.join(f'<path d="{d}" fill="none" stroke="#061524" stroke-width="9"/><path d="{d}" fill="{c}" fill-opacity=".14" stroke="{c}" stroke-width="4"/>' for d, c, *_ in lots)
    tags = ''.join(f'<span style="left:{x / 12:.1f}%;top:{y / 6.6:.1f}%">{E(name.split()[0])}</span>' for *_, x, y, name in lots)
    when = front_page.published(article)
    return f'''<div class="wrap spot"><figure class="spot-pic"><div class="spot-view"><img src="/{ASSETS}places/{cfg['image']}.jpg" width="1200" height="660" loading="lazy" decoding="async" alt="Aerial of two neighboring lots, outlined in gold and turquoise: {E(' and '.join(cfg['lots'].values()))}"/><svg viewBox="0 0 1200 660" aria-hidden="true">{lines}</svg>{tags}</div><figcaption>Aerial: <a href="{story_visuals.SOURCES[view['year']]}">Broward County Property Appraiser, {view['year']}</a>. County parcel lines are approximate.</figcaption></figure>
<div><h2>{E(cfg['headline'])}</h2><p class="dek">{E(cfg['text'])}</p><p class="fine">Last confirmed stage: {front_page.stage(article) or 'Filed'}, as of {ap(when.date(), True)}. A request isn’t an approval.</p>
<div class="actions"><a class="btn" href="{cfg['explore']}" data-promo="spotlight">Explore the properties</a><a class="btn ghost" href="{E(article['canonical_path'], quote=True)}">Read the reporting</a></div></div></div>'''


def market(data, days=30):
    """Comparable types only. A type with missing city records in either period is left out, not estimated."""
    start, end = windows(data, days)
    rows = []
    for layer, label in KINDS.items():
        prior = D.compare(data, layer, start, end)
        if not prior['reason']:
            rows.append((layer, label, D.tally(data, layer, start, end)['applications'], prior['before']))
    if len(rows) < 3:
        return ''
    top = max(max(a, b) for *_, a, b in rows) or 1
    big = max(rows, key=lambda r: abs(r[2] - r[3]))
    now, before = big[2], big[3]
    turn = 'held at' if now == before else ('rose to' if now > before else 'fell to')
    finding = f'{SENTENCE[big[0]]} {turn} {now}' + ('' if now == before else f' from {before}')
    first, last = start - timedelta(days), start - timedelta(1)
    bars = ''.join(f'<li><a href="/research/?layer={layer}&amp;days={days}#neighborhoods" data-promo="market"><b>{label}</b><span class="bar now" style="--n:{100 * a / top:.1f}%"><i></i>{a}</span><span class="bar was" style="--n:{100 * b / top:.1f}%"><i></i>{b}</span></a></li>' for layer, label, a, b in rows)
    return f'''<div><h2>{finding}</h2><p class="dek">Fort Lauderdale building permit applications over {days} days, next to the {days} days before.</p>
<p class="bar-key"><span class="now">{dates(start, end)}</span><span class="was">{dates(first, last)}</span></p>
<ul class="bars" aria-label="Applications by type of work, this period then the one before">{bars}</ul>
<p class="fine">Applications, not permits issued or work started. Each is counted once. Source: City of Fort Lauderdale permit records.</p>
<p><a class="more-link" href="/research/#today" data-promo="market">Explore filing trends</a></p></div>'''


def install(root, doc, articles):
    """Fill the homepage's research features. Returns the data file, for the caller's own labels."""
    root = Path(root)
    data = json.loads((root / D.FILE).read_text())
    out = root / OUT
    out.mkdir(exist_ok=True)
    frag = lambda s: BeautifulSoup(s, 'html.parser')
    where, top, counts = leaders(data, 'build', 90)
    (out / 'neighborhoods.svg').write_text(neighborhoods(root, data, counts, top))
    (out / 'heat.svg').write_text(heat(root, data))
    view = story_visuals.VIEWS['north-ocean']
    picture, near = nearby(root, data, view)
    (out / 'nearby.svg').write_text(picture)
    week, quarter = dates(*windows(data, 7)), dates(*windows(data, 90))
    lot = json.loads(Path(__file__).with_name('spotlight.json').read_text())['image']
    (out / 'property.jpg').write_bytes((root / ASSETS / 'places' / f'{lot}-lots.jpg').read_bytes())
    say = {
        'heat': f'Where {sum(n for *_, n in data["week"]):,} Fort Lauderdale filings clustered, {week}.',
        'neighborhoods': f'{names(where)} had the most addresses with new construction applications: {top}, {quarter}.' if top else 'New construction, demolition and renovation in 86 Fort Lauderdale areas.',
        'nearby': f'{near} filings within a mile of The Vue condo, {week}.',
    }
    for key, text in say.items():
        for slot in doc.select(f'[data-snapshot="{key}"]'):
            slot.string = text
    for slot in doc.select('[data-week-map]'):
        slot['data-through'] = data['through']
    slot = doc.select_one('[data-spotlight]')
    if slot:
        made = spotlight(root, articles)
        slot.append(frag(made)) if made else slot.decompose()
    slot = doc.select_one('[data-activity]')
    if slot:
        made = market(data)
        slot.append(frag(made)) if made else slot.decompose()
    return data
