"""Editorial imagery for the public reader. Specific views expire with their story revision."""
import hashlib
import json
import os
import re
from pathlib import Path
from html import escape
import markets

VIEWS = json.loads(Path(__file__).with_name('story_places.json').read_text())
ROOT = '/assets/site-20261129/places/'
SOURCES = {
    2025: 'https://tiles.arcgis.com/tiles/JMAJrTsHNLrSsWf5/arcgis/rest/services/2025_Aerials/MapServer',
    2026: 'https://tiles.arcgis.com/tiles/siQBicXvlHb2Oz23/arcgis/rest/services/Aerials_2026/MapServer',
}


def covers(view, revision):
    """A view belongs to the revisions a person checked it against. Usually one, or two while a correction is being published."""
    checked = view.get('revision')
    return revision in (checked if isinstance(checked, list) else [checked])


def street(view):
    """Google's own embeddable viewer. Google doesn't allow Street View pictures to be copied onto a page."""
    s = view.get('street')
    if not s:
        return None
    # A browser key, limited to this site by its owner. It comes from the repository's Actions variables, never from a file.
    key = os.environ.get('MAPS_KEY', '').strip()
    photo = (f"https://maps.googleapis.com/maps/api/streetview?size=640x376&amp;scale=2&amp;pano={s['pano']}&amp;heading={s['heading']}"
             f"&amp;pitch={s['pitch']}&amp;fov={s['fov']}&amp;return_error_code=true&amp;key={key}") if re.fullmatch(r'AIza[\w-]{35}', key) else ''
    return dict(photo=photo, title=escape(s['title'] + ', Google Street View', quote=True), captured=escape(s['captured']),
                url=f"https://www.google.com/maps/embed?pb=!4v1798339200000!6m8!1m7!1s{s['pano']}!2m2!1d{s['lat']}!2d{s['lon']}!3f{s['heading']}!4f{s['pitch']}!5f{s['zoom']}")


def smaller(src):
    """Lighter copies of a reviewed photo for phones, when they've been made. See STORY_IMAGES.md."""
    folder, name = src.rsplit('/', 1)
    copies = [(f'{folder}/small/{name[:-4]}-{w}.webp', w) for w in (800, 1200)]
    if not all((Path(__file__).parent.parent / path[1:]).is_file() for path, _ in copies):
        return ''
    return f' srcset="{", ".join(f"{path} {w}w" for path, w in copies)}" sizes="(max-width:999px) 100vw, 780px"'


def aerial(article, coverage, root=None):
    scopes = {scope[0] for scope in markets.location(article, coverage)}
    # Untagged reporting gets service-area context only while there is one market.
    active = {m['market'] for m in coverage['markets'] if m['public']}
    if (scopes or active) != {'broward'}:
        return None
    slug = next((k for k, v in VIEWS.items() if scopes and v.get('article') == article['article_id']
                 and covers(v, article['revision_id'])), 'broward')
    view = VIEWS[slug]
    src = ROOT + slug + '.jpg'
    if root is not None:
        if hashlib.sha256((Path(root) / src[1:]).read_bytes()).hexdigest() != view['sha256']:
            raise ValueError('Unreviewed aerial for ' + slug)
    year = view['year']
    return dict(src=src, alt=escape(view['alt']), caption=escape(view['caption']),
                credit=f'Broward County Property Appraiser · {year}', url=SOURCES[year],
                context=slug == 'broward', sizes=smaller(src), area=slug if view.get('area') else None, street=street(view))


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
    s = view.get('street')
    walk = f' data-street="{s["url"]}" data-street-title="{s["title"]}"' if s else ''
    return (f'<figure class="in-locator story-place"><div class="street"{walk}><img width="1200" height="660" '
            f'src="{view["src"]}"{view["sizes"]} alt="{view["alt"]}" decoding="async"/></div>'
            f'<figcaption>{view["caption"]} <a href="{view["url"]}">'
            f'Aerial · {view["credit"]}</a>{nearby}</figcaption></figure>')
