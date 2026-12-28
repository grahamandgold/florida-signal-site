"""The Intelligence page opening: Fort Lauderdale built from its own records.

Each neighborhood rises with the number of addresses that applied for one kind of work. The week's located filings
show as lights. Everything comes from the same files the research tools read, so the picture changes when they do.
`install` writes the data the browser animates and a still of the first view, for readers without scripts.
"""
import json
import math
from html import escape as E
from pathlib import Path

import findings
import research_data as D
import snapshots

ASSET = '/' + snapshots.ASSETS
FILE = snapshots.OUT + 'city.json'
STILL = snapshots.OUT + 'city.svg'
GROUND = snapshots.OUT + 'ground.svg'
# Seen from the ocean, looking northwest. city.js uses the same three numbers.
TURN, LEAN, TALL = 62, .5, 300
REACH = 1500  # How far the ground runs from the middle of the city, in map units.
STEP = 4  # The still's layer height. The browser uses finer layers.
WORK = [('build', 'New construction', 'New construction applications'), ('demo', 'Demolition', 'Demolition applications'), ('alter', 'Renovation', 'Alteration applications'),
        ('pool', 'Pools', 'Pool, spa and fountain applications'), ('dock', 'Docks', 'Dock, boatlift, seawall and piling applications'), ('addition', 'Additions', 'Addition applications')]
DAYS = 90


def said(who, top):
    if len(who) > 3:
        return f'{len(who)} neighborhoods tie at {top:,} addresses'
    if len(who) > 1:
        return f'{", ".join(who[:-1])} and {who[-1]} tie at {top:,} addresses'
    return f'{who[0]} leads with {top:,} addresses'


def scenes(data, found):
    """Only counts the shared findings call usable. A type with records missing is left out."""
    out = []
    for layer, label, noun in WORK:
        f = found.get(f'applications.{layer}.{DAYS}')
        if not f or not f['usable'] or f['leader_addresses'] < 5:
            continue
        counts = D.tally(data, layer, *D.window(data, DAYS))['areas']
        out.append({'key': layer, 'label': label, 'line': said(f['leaders'], f['leader_addresses']), 'note': f'{noun} by neighborhood, {D.dates(*D.window(data, DAYS))}.',
                    'link': f'/research/?layer={layer}&days={DAYS}#neighborhoods', 'counts': [counts.get(i, 0) for i in range(len(data['areas']))]})
    week = found['filings.7']
    if week['usable'] and data['week']:
        out.insert(0, {'key': 'week', 'label': 'Past week', 'line': f'{week["located"]:,} filings mapped citywide', 'note': f'Each light marks a place with permit filings, {D.dates(*D.window(data, 7))}.',
                       'link': '/research/?heat=on#data-room-live-map', 'counts': []})
    return out


def model(root, data, found):
    spots = {r['official']: r for r in json.loads((root / snapshots.ASSETS / 'atlas-20261212.json').read_text())}
    rows = [spots[name] for name in data['areas']]
    pts = [tuple(map(float, p.split(','))) for r in rows for p in r['path'].replace('M', ' ').replace('Z', ' ').split()]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return {'middle': [round((min(xs) + max(xs)) / 2), round((min(ys) + max(ys)) / 2)], 'turn': TURN, 'lean': LEAN, 'tall': TALL, 'reach': REACH,
            'areas': [[D.short(r['name']), r['x'], r['y'], r['path']] for r in rows], 'scenes': scenes(data, found), 'week': data['week']}


def place(made, x, y, z=0):
    a = math.radians(made['turn'])
    dx, dy = x - made['middle'][0], y - made['middle'][1]
    return dx * math.cos(a) - dy * math.sin(a), (dx * math.sin(a) + dy * math.cos(a)) * made['lean'] - z


def mix(a, b, t):
    pair = [(int(a[i:i + 2], 16), int(b[i:i + 2], 16)) for i in (1, 3, 5)]
    return '#' + ''.join(f'{round(p + (q - p) * t):02x}' for p, q in pair)


def roof(share):
    """The Research map's own color steps, run together."""
    steps = snapshots.RAMP
    at = min(len(steps) - 1.001, max(0, share) * (len(steps) - 1))
    return mix(steps[int(at)], steps[int(at) + 1], at % 1)


def still(made):
    """Slabs drawn from the ground up. Whatever is higher is always nearer the reader, so this order is exact."""
    first = made['scenes'][0]
    counts = first['counts'] or [0] * len(made['areas'])
    top = max(counts) or 1
    a = math.radians(made['turn'])
    mx, my = made['middle']
    cos, sin, lean = math.cos(a), math.sin(a), made['lean']
    floor = f'matrix({cos:.4f} {sin * lean:.4f} {-sin:.4f} {cos * lean:.4f} {-mx * cos + my * sin:.1f} {-(mx * sin + my * cos) * lean:.1f})'
    shapes = ''.join(f'<path id="a{i}" d="{r[3]}" transform="{floor}"/>' for i, r in enumerate(made['areas']))
    tall = [n / top * made['tall'] for n in counts]
    body = []
    for level in range(math.ceil(made['tall'] / STEP) + 1):
        z = level * STEP
        for i, h in enumerate(tall):
            lead = counts[i] == top and bool(first['counts'])
            cap = '#ffcf4a' if lead else roof(counts[i] / top)
            if h > z:
                body.append(f'<use href="#a{i}" y="{-z}" fill="{mix("#06182a", cap, .2 + .5 * z / made["tall"])}"/>')
            if z - STEP < h <= z:
                body.append(f'<use href="#a{i}" y="{-h:.1f}" fill="{cap}" stroke="{"#fff3cf" if lead else mix(cap, "#ffffff", .3)}" stroke-width="3" fill-opacity="{.94 if h else .5}"/>')
        if not first['counts']:
            break
    if first['key'] == 'week':
        for x, y, n in made['week']:
            px, py = place(made, x, y)
            up, size = 22 + 34 * math.sqrt(n), 11 + 6 * min(4, math.sqrt(n))
            body.append(f'<path d="M{px:.0f} {py:.0f}v{-up:.0f}" stroke="#72e6dc" stroke-opacity=".4" stroke-width="2.5"/><circle cx="{px:.0f}" cy="{py - up:.0f}" r="{size:.0f}" fill="url(#g)"/>')
    r = made['reach']
    fade = '<radialGradient id="g"><stop offset="0" stop-color="#e8fffc"/><stop offset=".3" stop-color="#72e6dc" stop-opacity=".7"/><stop offset="1" stop-color="#72e6dc" stop-opacity="0"/></radialGradient><radialGradient id="f"><stop offset=".45" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>'
    ground = f'<mask id="m"><ellipse cx="0" cy="0" rx="{r}" ry="{r * lean}" fill="url(#f)"/></mask><g mask="url(#m)"><g transform="{floor}">{made["ground"]}</g></g>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1000 -640 2000 1200" width="1200" height="720"><defs>{fade}{shapes}</defs>'
            f'<rect x="-1000" y="-640" width="2000" height="1200" fill="#04111e"/>{ground}{"".join(body)}</svg>\n')


def install(root, data, found):
    root = Path(root)
    made = model(root, data, found)
    x, y, r = *made['middle'], made['reach']
    box = (x - r, y - r, 2 * r, 2 * r)
    # The county's base map stops a little way offshore. The ocean carries on.
    sea = f'<rect x="4300" y="{box[1]}" width="{box[0] + 2 * r - 4300}" height="{2 * r}" fill="#25576e"/>'
    streets = snapshots.basemap(root, box) + sea
    (root / GROUND).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{" ".join(map(str, box))}" width="1500" height="1500"><rect x="{box[0]}" y="{box[1]}" width="{2 * r}" height="{2 * r}" fill="#0a2134"/>{streets}</svg>\n')
    (root / FILE).write_text(json.dumps(made, ensure_ascii=False, separators=(',', ':')))
    if made['scenes']:
        plain = snapshots.basemap(root, box, False)
        (root / STILL).write_text(still({**made, 'ground': f'<rect x="{box[0]}" y="{box[1]}" width="{2 * r}" height="{2 * r}" fill="#0a2134"/>{plain}{sea}'}))
    return made


def opening(root):
    """The moving picture and its controls. None when there's nothing sound to show."""
    file = Path(root) / FILE
    made = json.loads(file.read_text()) if file.is_file() else {'scenes': []}
    if not made['scenes']:
        return None
    first = made['scenes'][0]
    picture = (f'<div class="city" aria-hidden="true" data-model="/{FILE}" data-ground="/{GROUND}"><img alt="" decoding="async" fetchpriority="high" height="720" src="/{STILL}" width="1200"/><canvas></canvas>'
               + '<span class="city-tag" hidden></span>' * 3 + '</div>')
    tabs = ''.join(f'<button type="button" aria-pressed="{"true" if s is first else "false"}">{E(s["label"])}</button>' for s in made['scenes'])
    bar = (f'<div class="wrap city-bar"><p class="city-say"><a href="{E(first["link"], quote=True)}">{E(first["line"])}</a><small>{E(first["note"])}</small></p>'
           f'<div class="city-tabs" role="group" aria-label="What the picture shows" hidden>{tabs}<button type="button" class="city-stop" aria-label="Pause the picture"><i></i></button></div></div>')
    return picture, bar
