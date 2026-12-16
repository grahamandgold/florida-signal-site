"""Editorial imagery for the public reader. Specific views expire with their story revision."""
import hashlib
import json
from pathlib import Path
from html import escape
import markets

VIEWS = json.loads(Path(__file__).with_name('story_places.json').read_text())
ROOT = '/assets/site-20261129/places/'
SOURCES = {
    2025: 'https://tiles.arcgis.com/tiles/JMAJrTsHNLrSsWf5/arcgis/rest/services/2025_Aerials/MapServer',
    2026: 'https://tiles.arcgis.com/tiles/siQBicXvlHb2Oz23/arcgis/rest/services/Aerials_2026/MapServer',
}


def aerial(article, coverage, root=None):
    scopes = {scope[0] for scope in markets.location(article, coverage)}
    # Untagged reporting gets service-area context only while there is one market.
    active = {m['market'] for m in coverage['markets'] if m['public']}
    if (scopes or active) != {'broward'}:
        return None
    slug = next((k for k, v in VIEWS.items() if scopes and v.get('article') == article['article_id']
                 and v.get('revision') == article['revision_id']), 'broward')
    view = VIEWS[slug]
    src = ROOT + slug + '.jpg'
    if root is not None:
        if hashlib.sha256((Path(root) / src[1:]).read_bytes()).hexdigest() != view['sha256']:
            raise ValueError('Unreviewed aerial for ' + slug)
    year = view['year']
    return dict(src=src, alt=escape(view['alt']), caption=escape(view['caption']),
                credit=f'Broward County Property Appraiser · {year}', url=SOURCES[year],
                context=slug == 'broward', area=slug if view.get('area') else None)


def lead_size(article, view):
    """Reserve the panoramic crop for reviewed locations or large landscape photos."""
    if view:
        return 'compact' if view['context'] else 'wide'
    photo = next((m for m in article.get('media') or [] if m.get('role') == 'photo'), None)
    if not photo:
        return 'text'
    w, h = photo.get('width'), photo.get('height')
    if type(w) is int and type(h) is int and w >= 1100 and h >= 550 and 1.4 <= w / h <= 2.25:
        return 'wide'
    return 'compact'


def figure(view):
    nearby = (f'<a class="view-nearby" href="/nearby/#view-{view["area"]}">'
              'Explore records around this area →</a>') if view['area'] else ''
    return (f'<figure class="in-locator story-place"><img width="1200" height="660" '
            f'src="{view["src"]}" alt="{view["alt"]}" decoding="async"/>'
            f'<figcaption>{view["caption"]} <a href="{view["url"]}">'
            f'Aerial · {view["credit"]}</a>{nearby}</figcaption></figure>')
