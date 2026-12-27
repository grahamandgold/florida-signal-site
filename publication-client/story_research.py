"""One research link per story, chosen from the story's own signed facts. No match means no card."""
import json
import math
import re
from html import escape as E
from pathlib import Path
from urllib.parse import quote

import markets
import research_data as D
import snapshots as S
import story_visuals

BUILDING = {'development-permits', 'construction-permits', 'construction', 'planning-requests', 'zoning-land-use',
            'live-local-act', 'affordable-housing', 'multifamily-residential', 'townhomes-single-family', 'commercial-real-estate'}


def area_map(root, name):
    """The story's neighborhood on the county base map."""
    path = S.shapes(root)[name]
    n = [int(v) for v in re.findall(r'-?\d+', path)]
    xs, ys = n[::2], n[1::2]
    w = max((max(xs) - min(xs)) * 1.9, (max(ys) - min(ys)) * 1.35 * 1.6, 420)
    box = ((min(xs) + max(xs)) / 2 - w / 2, (min(ys) + max(ys)) / 2 - w / 3.2, w, w / 1.6)
    shape = f'<path d="{path}" fill="#1eabae" fill-opacity=".45" stroke="#ffcf70" stroke-width="{w / 150:.0f}" fill-rule="evenodd"/>'
    return S.svg(' '.join(f'{v:.0f}' for v in box), S.basemap(root, box) + shape)


def html(link, title, text, action, picture=''):
    image = f'<img src="{picture}" width="640" height="400" alt="" loading="lazy"/>' if picture else ''
    return (f'<aside class="story-research" aria-label="Related research">{image}<div><h2>{E(title)}</h2><p>{E(text)}</p>'
            f'<a class="btn" data-promo="story" href="{E(link, quote=True)}">{E(action)}</a></div></aside>')


def card(article, coverage, root, data):
    root = Path(root)
    slugs = {t['slug'] for t in article.get('taxonomy') or []}
    place = story_visuals.aerial(article, coverage)
    view = story_visuals.VIEWS.get(place['area']) if place and place['area'] else None
    folio = next((m[1] for e in article.get('entities') or [] if e.get('type') == 'parcel'
                  for m in [re.fullmatch(r'Parcel (\w{12})', e.get('label') or '')] if m), None)
    if folio:
        return html(f'/research/?parcel={folio}#parcel', 'See this property on the map',
                    'Open the lot lines, the aerial and the public records we have around this property.', 'Explore the property')
    area = None
    if view and slugs & BUILDING:
        hits = [name for name, _, polys in D.boundaries(root) if any(D.inside(view['lon'], view['lat'], p) for p in polys)]
        area = hits[0] if len(hits) == 1 else None
    start, end = S.windows(data, 90)
    if area:
        # Lead with the kind of work the story covers. If the area has none of it, show the next kind it does have.
        repair = re.search(r'\b(repair|restoration|soffit|renovat)', article['headline'], re.I)
        i = data['areas'].index(area)
        work = {'alter': 'alteration', 'build': 'new construction', 'demo': 'demolition', 'roof': 're-roofing'}
        order = ['alter', 'build', 'demo', 'roof'] if repair else ['build', 'demo', 'alter', 'roof']
        found = [(k, D.tally(data, k, start, end)['areas'].get(i, 0)) for k in order]
        layer, n = next(((k, v) for k, v in found if v), (None, 0))
        area = area if layer else None
    if area:
        short = S.SHORT.sub('', area).strip()
        slug = re.sub(r'[^a-z0-9]+', '-', short.lower()).strip('-')
        (root / S.OUT / f'area-{slug}.svg').write_text(area_map(root, area))
        count = f'{n:,} {"address" if n == 1 else "addresses"} in {short} had {work[layer]} applications'
        return html(f'/research/?layer={layer}&area={quote(short)}&days=90#neighborhoods', f'What else is being filed in {short}',
                    f'{count}, {S.dates(start, end)}. Compare it with the rest of Fort Lauderdale.', 'Explore the neighborhood', f'/{S.OUT}area-{slug}.svg')
    if 'public-meetings' in slugs and 'fort-lauderdale' in json.dumps([list(s) for s in markets.location(article, coverage)]):
        return html('/meetings/', 'Upcoming public meetings', 'See the dates we’ve checked for Fort Lauderdale boards and the City Commission.', 'See the calendar')
    return ''
