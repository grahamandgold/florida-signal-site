"""Fort Lauderdale permit activity for Research and the homepage, rebuilt once a day.

Source: the same public permit records the site's search and maps read, through the public key.
The published file holds counts and shapes only: a date, a type of work, an area and an address
number that means nothing outside the file. RESEARCH_DATA.md explains the rules used here.
"""
import hashlib
import json
import math
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ZONE = ZoneInfo('America/New_York')
RECORDS = 'https://jrjewmzkyluxdywyusrw.supabase.co/rest/v1/'
KEY = 'sb_publishable_dEyBjKE_vcTj3YYx4p6XvA_xnkVW3Wb'  # Public by design. The browser uses the same one.
FILE = 'assets/site-20261129/research-data.json'
AREAS = 'assets/site-20261129/ftl-neighborhoods.geojson'
# Earlier records carry vaguer type labels: most 2025 dock and pool permits are filed under
# "Structural Permit". Counting from here keeps one definition for every comparison.
START = date(2026, 5, 1)
TYPES = {
    'New Construction Permit': 'build', 'Demolition Permit': 'demo', 'Alteration Permit': 'alter',
    'Addition Permit': 'addition', 'Residential Addition Permit': 'addition',
    'Pool-Spa-Fountain Permit': 'pool', 'Boatlift-Dock-Seawall-Pile Permit': 'dock',
    'Walk-Thru - Window and Door': 'window', 'Window and Door Permit': 'window',
    'Walk-Thru - Re-Roof': 'roof', 'Re-Roof Permit': 'roof',
    'Shutter Permit': 'shutter', 'Walk-Thru - Shutters': 'shutter', 'Generator Permit': 'generator',
}
LAYERS = ['build', 'demo', 'alter', 'addition', 'pool', 'dock', 'window', 'roof', 'shutter', 'generator']
SAME_DAY = ('window', 'roof', 'shutter')  # These include same-day ("Walk-Thru") permits, which have their own numbering.
NUMBER = re.compile(r'(BLD|ELE|PLB|MEC)-[A-Z0-9]+-(\d{4})(\d{4})$')
WALK = re.compile(r'BLD-([A-Z]+)-WT-(\d{4})(\d{4})$')
OFFICE = re.compile(r'BLD-(CRR|PR|VOID|COC)-(\d{4})(\d{4})$')


def identity(number):
    """One application can hold a temporary number (BLD-GEN-26110390) and a final one (BLD-RDEM-26110390)."""
    walk = WALK.match(number)
    if walk:
        return 'WT-' + walk[1], walk[2], walk[3]
    m = NUMBER.match(number)
    return (m[1], m[2], m[3]) if m and not OFFICE.match(number) else (number,)


def street(address):
    """The building, without unit, ZIP or spacing differences."""
    text = re.sub(r'\s*(?:#|\b(?:UNIT|APT|STE|SUITE)\b).*$', '', (address or '').upper().split(',')[0])
    return re.sub(r'[^A-Z0-9]+', ' ', text).strip()


def inside(x, y, rings):
    def hit(ring):
        on, j = False, len(ring) - 1
        for i, (xi, yi) in enumerate(ring):
            xj, yj = ring[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                on = not on
            j = i
        return on
    return hit(rings[0]) and not any(hit(r) for r in rings[1:])


def project(lon, lat):
    """The grid shared by broward.svg, the neighborhood shapes and the preview pictures."""
    def merc(v):
        return math.asinh(math.tan(math.radians(v)))
    return round((lon + 80.5) * 10000), round((merc(26.36) - merc(lat)) * 4901 / (merc(26.36) - merc(25.92)))


def boundaries(root):
    out = []
    for f in json.loads((Path(root) / AREAS).read_text())['features']:
        g = f['geometry']
        polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
        xs = [p[0] for poly in polys for p in poly[0]]
        ys = [p[1] for poly in polys for p in poly[0]]
        out.append((f['properties']['OFFICIALNAME'].strip(), (min(xs), min(ys), max(xs), max(ys)), polys))
    return out


def gaps(rows, pattern, families=None):
    """Dates where a run of the city's own sequential numbers never reached the public records."""
    runs = {}
    for r in rows:
        m = pattern.match(r['permit_number'])
        if m and (not families or m[1] in families):
            seq = runs.setdefault(m[1], {})
            k = (m[2], int(m[3]))
            seq[k] = min(seq.get(k, '9'), r['applied_date'][:10])
    found = []
    for seq in runs.values():
        ordered = sorted(seq.items())
        for (a, first), (b, last) in zip(ordered, ordered[1:]):
            missing = b[1] - a[1] - 1 if a[0] == b[0] else b[1] - 1
            if missing >= 8 and first <= last:
                found.append((first, last))
    merged = []
    for first, last in sorted(found):
        if merged and date.fromisoformat(first) - date.fromisoformat(merged[-1][1]) <= timedelta(3):
            merged[-1][1] = max(merged[-1][1], last)
        else:
            merged.append([first, last])
    return merged


def compile_records(rows, areas, now):
    """Turn raw rows into the published file. No network access."""
    collected = max(r['first_seen_at'] for r in rows)
    # The collection run on a given day can miss that evening's filings, so the last full day is the one before.
    through = min(date.fromisoformat(collected[:10]), now.astimezone(ZONE).date()) - timedelta(1)
    if through < START + timedelta(14):
        raise ValueError('Not enough records')
    days = (through - START).days + 1
    every, mapped = [0] * days, [0] * days
    apps = {}
    for r in rows:
        n = (date.fromisoformat(r['applied_date'][:10]) - START).days
        if not 0 <= n < days:
            continue
        located = r['lat'] is not None and r['lon'] is not None
        every[n] += 1
        mapped[n] += located
        layer = TYPES.get(r['permit_type'])
        if not layer:
            continue
        key = (layer, *identity(r['permit_number']))
        old = apps.get(key)
        if old and (old[0], not old[2]) <= (n, not located):
            continue
        apps[key] = (n, r, located)
    if every[-1] == 0 and every[-2] == 0 and through.weekday() < 5 and sum(every[-7:]) < 100:
        raise ValueError('The latest week looks empty')
    numbers, out = {}, []
    for (layer, *_), (n, r, located) in sorted(apps.items(), key=lambda x: (x[1][0], x[0])):
        name = street(r['address'])
        place = numbers.setdefault(name, len(numbers)) if name else -1
        found = []
        if located:
            for i, (_, (x0, y0, x1, y1), polys) in enumerate(areas):
                if x0 <= r['lon'] <= x1 and y0 <= r['lat'] <= y1 and any(inside(r['lon'], r['lat'], p) for p in polys):
                    found.append(i)
        out.append([n, LAYERS.index(layer), place, *found])
    # Last seven days on the site's map grid (about 30 feet), for the preview pictures.
    spots = {}
    for r in rows:
        if r['lat'] is not None and r['lon'] is not None and days - 7 <= (date.fromisoformat(r['applied_date'][:10]) - START).days < days:
            spot = project(r['lon'], r['lat'])
            spots[spot] = spots.get(spot, 0) + 1
    walk = gaps(rows, WALK, {'ROOF', 'WIN'})
    return {
        'version': 1, 'from': START.isoformat(), 'through': through.isoformat(), 'collected': collected[:19],
        'built': now.astimezone(ZONE).date().isoformat(), 'layers': LAYERS, 'areas': [a[0] for a in areas],
        'gaps': {**{k: walk for k in SAME_DAY}, 'all': gaps(rows, OFFICE)},
        'filings': every, 'mapped': mapped, 'applications': out, 'week': [[*k, n] for k, n in sorted(spots.items())],
    }


def digest(data):
    return hashlib.sha256(json.dumps({k: v for k, v in data.items() if k != 'built'}, sort_keys=True).encode()).hexdigest()


def read(path, params, tries=5):
    url = RECORDS + path + '?' + urllib.parse.urlencode(params)
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={'apikey': KEY, 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.loads(r.read())
        except (OSError, ValueError):
            if attempt == tries - 1:
                raise
            time.sleep(1 + attempt * 2)


def fetch_day(day):
    rows = []
    while True:
        page = read('permits', {'select': 'permit_number,permit_type,address,lat,lon,applied_date,first_seen_at',
                                'applied_date': f'eq.{day}', 'region': 'eq.FTL', 'order': 'permit_number.asc',
                                'limit': 1000, 'offset': len(rows)})
        rows += page
        if len(page) < 1000:
            return rows


def build(root, now=None):
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(ZONE).date()
    days = [START + timedelta(i) for i in range((today - START).days + 1)]
    with ThreadPoolExecutor(4) as pool:
        rows = [r for part in pool.map(fetch_day, days) for r in part]
    return compile_records(rows, boundaries(root), now)


def refresh(root, state, work, now=None):
    """Rebuild after 6 a.m. Eastern when the records are newer than the published file. Returns (state, changed).

    A failure leaves yesterday's file, with yesterday's dates on it, in place.
    """
    now = now or datetime.now(timezone.utc)
    local = now.astimezone(ZONE)
    if state and (state['built'] >= local.date().isoformat() or local.hour < 6 or local.minute >= 10):
        return state, False
    try:
        if state and read('dashboard_cache', {'select': 'updated_at', 'id': 'eq.1'}, 2)[0]['updated_at'][:19] <= state['collected']:
            return state, False
        data = build(root, now)
    except (OSError, ValueError, KeyError, IndexError) as problem:
        print('Research data not refreshed:', type(problem).__name__)
        return state, False
    (Path(work) / 'research.json').write_text(json.dumps(data, separators=(',', ':')) + '\n')
    fresh = {'built': data['built'], 'collected': data['collected'], 'digest': digest(data)}
    return fresh, not state or fresh['digest'] != state['digest']


# ---- Reading the file. research-data.js does the same sums in the browser. ----

def tally(data, layer, start, end):
    """Applications, addresses, and addresses by area, from start to end inclusive."""
    base = date.fromisoformat(data['from'])
    a, b, k = (start - base).days, (end - base).days, data['layers'].index(layer)
    places, areas, n = set(), {}, 0
    for day, kind, place, *found in data['applications']:
        if kind == k and a <= day <= b:
            n += 1
            if place >= 0:
                places.add(place)
                for i in found:
                    areas.setdefault(i, set()).add(place)
    return {'applications': n, 'addresses': len(places), 'areas': {i: len(v) for i, v in areas.items()}}


def filings(data, start, end, key='filings'):
    base = date.fromisoformat(data['from'])
    return sum(data[key][max(0, (start - base).days):(end - base).days + 1])


def compare(data, layer, start, end):
    """The same number of days just before. Says why when the two can't fairly be compared."""
    length = (end - start).days + 1
    before = start - timedelta(length)
    if before < date.fromisoformat(data['from']):
        return {'before': None, 'reason': 'early'}
    prior = tally(data, layer, before, start - timedelta(1))['applications']
    if any(date.fromisoformat(a) <= end and date.fromisoformat(b) >= before for a, b in data['gaps'].get(layer, [])):
        return {'before': prior, 'reason': 'gap'}
    return {'before': prior, 'reason': None}
