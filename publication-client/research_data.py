"""Fort Lauderdale permit activity for Research and the homepage, rebuilt every morning.

Source: the same public permit records the site's search and maps read, through the public key.
The published file holds counts and shapes only: a date, a type of work, an area and an address
number that means nothing outside the file. RESEARCH_DATA.md explains the rules used here.
"""
import hashlib
import http.client
import json
import math
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from statistics import median
from zoneinfo import ZoneInfo

ZONE = ZoneInfo('America/New_York')
RECORDS = 'https://jrjewmzkyluxdywyusrw.supabase.co/rest/v1/'
KEY = 'sb_publishable_dEyBjKE_vcTj3YYx4p6XvA_xnkVW3Wb'  # Public by design. The browser uses the same one.
FILE = 'assets/site-20261129/research-data.json'
RECORD_FILE = 'assets/site-20261129/broward-sample.json'  # Single records for the nearby list. Planning entries are chosen by hand.
AREAS = 'assets/site-20261129/ftl-neighborhoods.geojson'
HELD = Path(__file__).with_name('held_findings.json')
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
MORNING = 5  # Eastern. The site is rebuilt at the first run after this, even if no new records came in.
LOADING = ('21:50', '23:15')  # The city's nightly report loads and mirrors in batches. Never read halfway through.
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


def holidays(year):
    """City holidays, when a near-empty day is expected."""
    def nth(month, weekday, n):
        first = date(year, month, 1)
        return first + timedelta((weekday - first.weekday()) % 7 + 7 * (n - 1))
    memorial = max(d for d in (date(year, 5, 25) + timedelta(i) for i in range(7)) if d.weekday() == 0)
    thanks = nth(11, 3, 4)
    fixed = [date(year, 1, 1), date(year, 6, 19), date(year, 7, 4), date(year, 11, 11), date(year, 12, 24), date(year, 12, 25)]
    observed = [d + timedelta({5: -1, 6: 1}.get(d.weekday(), 0)) for d in fixed]
    return {*fixed, *observed, nth(1, 0, 3), nth(2, 0, 3), memorial, nth(9, 0, 1), thanks, thanks + timedelta(1)}


def confirmed(counts, last):
    """The last day that looks fully collected. An ordinary weekday far below its usual volume is held back, with everything after it."""
    good = last
    for back in range(8):
        day = last - timedelta(back)
        n = (day - START).days
        if day.weekday() > 4 or day in holidays(day.year):
            continue
        usual = [counts[n - 7 * k] for k in range(1, 9) if n - 7 * k >= 0 and day - timedelta(7 * k) not in holidays((day - timedelta(7 * k)).year)]
        if usual and median(usual) >= 10 and counts[n] < .2 * median(usual):
            good = day - timedelta(1)
        else:
            return good
    raise ValueError('The latest week looks empty')


def applications(rows, days):
    """One entry per application: {(type, number): (day, row, located)}."""
    apps = {}
    for r in rows:
        n = (date.fromisoformat(r['applied_date'][:10]) - START).days
        layer = TYPES.get(r['permit_type'])
        if not layer or not 0 <= n < days:
            continue
        located = r['lat'] is not None and r['lon'] is not None
        key = (layer, *identity(r['permit_number']))
        old = apps.get(key)
        if not old or (old[0], not old[2]) > (n, not located):
            apps[key] = (n, r, located)
    return apps


def found_in(r, areas):
    return [i for i, (_, (x0, y0, x1, y1), polys) in enumerate(areas)
            if x0 <= r['lon'] <= x1 and y0 <= r['lat'] <= y1 and any(inside(r['lon'], r['lat'], p) for p in polys)]


def compile_records(rows, areas, now):
    """Turn raw rows into the published file. No network access."""
    collected = max(r['first_seen_at'] for r in rows)
    # The collection run on a given day can miss that evening's filings, so the last full day is the one before.
    through = min(date.fromisoformat(collected[:10]), now.astimezone(ZONE).date()) - timedelta(1)
    if through < START + timedelta(14):
        raise ValueError('Not enough records')
    counts = [0] * ((through - START).days + 1)
    for r in rows:
        n = (date.fromisoformat(r['applied_date'][:10]) - START).days
        if 0 <= n < len(counts):
            counts[n] += 1
    collected_through, through = through, confirmed(counts, through)
    days = (through - START).days + 1
    every, mapped = counts[:days], [0] * days
    for r in rows:
        n = (date.fromisoformat(r['applied_date'][:10]) - START).days
        if 0 <= n < days and r['lat'] is not None and r['lon'] is not None:
            mapped[n] += 1
    apps = applications(rows, days)
    numbers, out = {}, []
    for (layer, *_), (n, r, located) in sorted(apps.items(), key=lambda x: (x[1][0], x[0])):
        name = street(r['address'])
        place = numbers.setdefault(name, len(numbers)) if name else -1
        out.append([n, LAYERS.index(layer), place, *(found_in(r, areas) if located else [])])
    # Last seven days on the site's map grid (about 30 feet), for the preview pictures.
    spots = {}
    for r in rows:
        if r['lat'] is not None and r['lon'] is not None and days - 7 <= (date.fromisoformat(r['applied_date'][:10]) - START).days < days:
            spot = project(r['lon'], r['lat'])
            spots[spot] = spots.get(spot, 0) + 1
    walk = gaps(rows, WALK, {'ROOF', 'WIN'})
    return {
        'version': 1, 'from': START.isoformat(), 'through': through.isoformat(), 'collected': collected[:19],
        'waiting': (collected_through - through).days, 'built': now.astimezone(ZONE).strftime('%Y-%m-%dT%H:%M'), 'layers': LAYERS, 'areas': [a[0] for a in areas],
        'gaps': {**{k: walk for k in SAME_DAY}, 'all': gaps(rows, OFFICE)},
        'filings': every, 'mapped': mapped, 'applications': out, 'week': [[*k, n] for k, n in sorted(spots.items())],
    }


def timelines(apps, areas, days):
    """The newest address where demolition was filed first, and the newest where construction was. Same address, not proof of one project."""
    places = {}
    for (layer, *_), (n, r, located) in apps.items():
        name = street(r['address'])
        if layer in ('demo', 'build') and name and n >= days - 180:
            old = places.setdefault(name, {}).get(layer)
            if not old or (n, r['permit_number']) < (old[0], old[1]['permit_number']):
                places[name][layer] = (n, r, located)
    out = []
    for first, second in (('demo', 'build'), ('build', 'demo')):
        pairs = [(p[second][0], p[first][1]['permit_number'], p) for p in places.values() if len(p) == 2 and p[first][0] < p[second][0]]
        if pairs:
            _, _, p = max(pairs, key=lambda x: x[:2])
            where = [i for k in (first, second) if p[k][2] for i in found_in(p[k][1], areas)]
            out.append({'first': first, 'days': p[second][0] - p[first][0], 'area': areas[where[0]][0] if where else '',
                        **{k: [p[k][1]['applied_date'][:10], p[k][1]['permit_number']] for k in (first, second)}})
    return out


def county(root):
    """The Census county line the browser code already carries. FAA's own county flag is a rough box."""
    deltas = re.search(r"\}\)\(\[([-\d,\s]+)\]\)", (Path(root) / 'signals.js').read_text())[1]
    n = [int(v) for v in deltas.replace('\n', '').split(',') if v.strip()]
    x = y = 0
    ring = []
    for dx, dy in zip(n[::2], n[1::2]):
        x, y = x + dx, y + dy
        ring.append((x / 1e6, y / 1e6))
    if len(ring) < 100:
        raise ValueError('County line unreadable')
    return [ring]


def records(rows, data, areas, faa, line=None):
    """Recent single records for the property tool's nearby list: 30 days of building applications, 90 days of FAA cases."""
    days = len(data['filings'])
    apps = applications(rows, days)
    recent = sorted(((r['applied_date'][:10], r['permit_number'], r) for n, r, located in apps.values() if located and n >= days - 30), key=lambda x: x[:2], reverse=True)
    return {'through': data['through'], 'timelines': timelines(apps, areas, days),
            'permits': [[number, day, round(r['lat'], 6), round(r['lon'], 6), re.sub(r'\s+', ' ', r['address'] or '').split(',')[0].strip(), r['permit_type'], None, ''] for day, number, r in recent],
            'faa': [[r['asn'], r['date_entered'][:10], r['lat'], r['lon'], (r['nearest_city'] or '').title(), (r['structure_type'] or 'Structure').replace('$', ' ').title(), r['agl_height'], '', ''] for r in faa if not line or inside(r['lon'], r['lat'], line)]}


def fixed(payload, today):
    """Findings whose sources the public site can't read directly. Kept with their own dates until the data service publishes counts.

    `payload` is the public dashboard row. When it carries `research`, valid newer counts replace the held ones.
    """
    out = json.loads(HELD.read_text())
    feed = (payload or {}).get('research')
    if not isinstance(feed, dict) or feed.get('version') != 1:
        return out
    names = {a[0] for a in boundaries(HELD.parents[1])}
    whole = lambda v: type(v) is int and v >= 0
    for key, width in (('plans', 2), ('impact', 2), ('land', 4)):
        part = feed.get(key)
        try:
            a, b = date.fromisoformat(part.get('from', part['through'])), date.fromisoformat(part['through'])
            ok = a <= b <= today and part['through'] > out[key]['through'] and set(part['areas']) <= names and all(len(v) == width and all(map(whole, v)) and v[-1] <= v[0] for v in part['areas'].values())
            if key != 'land':
                ok = ok and bool(part['from'])
            if key == 'impact':
                ok = ok and 0 <= part['mention'] <= part['described'] <= part['applications'] and whole(part['addresses'])
            if ok:
                out[key] = {k: part[k] for k in out[key] if k in part} | {'areas': part['areas']}
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
    return out


def settle(data):
    """Apply a reviewed correction to a held count as soon as it ships. Without this, yesterday's file keeps the old one until the next rebuild."""
    for key, part in json.loads(HELD.read_text()).items():
        was = data.setdefault('fixed', {}).get(key)
        if not was or ('areas' not in was and was['through'] <= part['through']):
            data['fixed'][key] = part
    return data


def review(data, old):
    """Reasons not to publish a new file over the old one. City records are added and corrected, never removed in bulk."""
    if not old:
        return []
    problems = []
    if data['through'] < old['through']:
        problems.append(f"ends {data['through']}, before the published {old['through']}")
    if data['areas'] != old['areas'] or data['from'] != old['from']:
        problems.append('covers different areas or a different start date')
        return problems
    n = min(len(data['filings']), len(old['filings']))
    last = date.fromisoformat(data['from']) + timedelta(n - 1)
    count = lambda d: sum(1 for a in d['applications'] if a[0] < n)
    for label, new, was in (('filings', sum(data['filings'][:n]), sum(old['filings'][:n])), ('located filings', sum(data['mapped'][:n]), sum(old['mapped'][:n])), ('applications', count(data), count(old))):
        if new < .98 * was:
            problems.append(f'{label} through {last} fell from {was:,} to {new:,}')
    return problems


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


def newest(today):
    """When the newest record reached the public database, from the last few days of filings."""
    seen = [r['first_seen_at'][:19] for i in range(5) for r in read('permits', {'select': 'first_seen_at', 'applied_date': f'eq.{today - timedelta(i)}', 'region': 'eq.FTL', 'limit': 1000}, 3)]
    if not seen:
        raise ValueError('No filings in five days')
    return max(seen)


def build(root, now=None):
    """Read everything once. Returns the counts file and the single-record file, made from the same rows."""
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(ZONE).date()
    days = [START + timedelta(i) for i in range((today - START).days + 1)]
    with ThreadPoolExecutor(4) as pool:
        rows = [r for part in pool.map(fetch_day, days) for r in part]
    areas = boundaries(root)
    data = compile_records(rows, areas, now)
    data['fixed'] = fixed(read('dashboard_cache', {'select': 'payload', 'id': 'eq.1'})[0]['payload'], today)
    faa = read('faa_oeaaa', {'select': 'asn,date_entered,structure_type,agl_height,nearest_city,lat,lon', 'in_broward': 'eq.true', 'lat': 'not.is.null', 'lon': 'not.is.null',
                             'date_entered': f'gte.{today - timedelta(90)}', 'order': 'date_entered.desc,asn.asc', 'limit': 1000})
    return data, records(rows, data, areas, faa, county(root))


def due(state, seen, now):
    """Why the file should be rebuilt now, or nothing."""
    local = now.astimezone(ZONE)
    if LOADING[0] <= local.strftime('%H:%M') < LOADING[1]:
        return ''
    if not state:
        return 'first build'
    if seen > state['collected']:
        return 'new records'
    morning = local.strftime(f'%Y-%m-%dT{MORNING:02d}:00')
    return 'morning rebuild' if state['built'] < morning <= local.strftime('%Y-%m-%dT%H:%M') else ''


def upcoming(now):
    """The next time new data is expected on the site: after tonight's load, or the 5 a.m. rebuild."""
    local = now.astimezone(ZONE)
    today = local.replace(second=0, microsecond=0)
    hour, minute = map(int, LOADING[1].split(':'))
    slots = [today.replace(hour=MORNING, minute=0), today.replace(hour=hour, minute=minute), (today + timedelta(1)).replace(hour=MORNING, minute=0)]
    return next(s for s in slots if s > local).strftime('%Y-%m-%dT%H:%M')


def refresh(root, state, work, now=None, old=None):
    """Rebuild after new records land and every morning after 5 a.m. Eastern. Returns (state, changed, note).

    `old` returns the published file. Both files are replaced together or not at all. A failure leaves the last
    verified files, with their own dates on them, in place.
    """
    now = now or datetime.now(timezone.utc)
    try:
        reason = due(state, newest(now.astimezone(ZONE).date()) if state else '', now)
        if not reason:
            return state, False, 'Up to date'
        data, single = build(root, now)
        problems = review(data, old() if old and state else None)
        if problems:
            return state, False, 'Held: ' + '; '.join(problems)
    except (OSError, http.client.HTTPException, ValueError, KeyError, IndexError, TypeError) as problem:
        return state, False, f'Failed: {type(problem).__name__}' + (f' ({problem})' if type(problem) is ValueError else '')
    for name, content in (('research.json', data), ('records.json', single)):
        (Path(work) / name).write_text(json.dumps(content, separators=(',', ':')) + '\n')
    fresh = {'built': data['built'], 'collected': data['collected'], 'digest': digest(data)}
    return fresh, True, f"Rebuilt through {data['through']}: {reason}"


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


SHORT = re.compile(r' (?:Residential Association|(?:Civic |Homeowners |Home Owners |Improvement |Neighborhood |Residents |Community |Townhouse |Master )?Association|HOA|Neighborhood)(?:,? Inc\.?)?$')
MONTHS = ['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.']
SMALL = 20


def short(name):
    return SHORT.sub('', name).strip()


def ap(day, year=True):
    return f'{MONTHS[day.month - 1]} {day.day}' + (f', {day.year}' if year else '')


def dates(a, b):
    return f'{ap(a, a.year != b.year)} – {ap(b)}'


def window(data, days):
    end = date.fromisoformat(data['through'])
    return end - timedelta(days - 1), end


def percent(now, before):
    """No percentage when the counts are too small to mean much."""
    return math.floor(100 * (now - before) / before + .5) if before >= SMALL and now + before >= 2 * SMALL else None


def sentence(now, prior, start, end, gap=None):
    """The one plain sentence about a change. Every page, graphic and script uses this wording."""
    days = (end - start).days + 1
    first, last = start - timedelta(days), start - timedelta(1)
    span = 'the ' + ('week' if days == 7 else f'{days:,} days') + f' before ({dates(first, last)})'
    if prior['reason'] == 'early':
        return 'No fair comparison yet. The city’s records use one consistent set of labels from May 1, 2026, and the earlier period starts before that.'
    if prior['reason'] == 'gap':
        return f'We aren’t showing a change here. Some city records from {dates(*map(date.fromisoformat, gap))} never reached us, so the two periods don’t match.'
    before = prior['before']
    if now == before:
        return f'The same as {span}.'
    way, change = 'Up' if now > before else 'Down', percent(now, before)
    if change is None:
        return f'{way} from {before:,} in {span}. The numbers are too small to call a trend.'
    if abs(change) < 10:
        return f'About the same as {span}, which had {before:,}.'
    return f'{way} {abs(change)}% from {before:,} in {span}.'


def both(data, one, two, start, end):
    """Addresses with both kinds of application, citywide and by area."""
    base = date.fromisoformat(data['from'])
    a, b, kinds = (start - base).days, (end - base).days, [data['layers'].index(k) for k in (one, two)]
    seen, areas = {k: set() for k in kinds}, {k: {} for k in kinds}
    for day, kind, place, *found in data['applications']:
        if kind in seen and a <= day <= b and place >= 0:
            seen[kind].add(place)
            for i in found:
                areas[kind].setdefault(i, set()).add(place)
    x, y = (areas[k] for k in kinds)
    return {'addresses': len(seen[kinds[0]] & seen[kinds[1]]), 'areas': {i: len(x[i] & y[i]) for i in x if i in y and x[i] & y[i]}}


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
