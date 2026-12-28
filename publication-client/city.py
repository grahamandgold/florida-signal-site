"""The Intelligence page opening: Fort Lauderdale built from its own records.

The week's located filings show as lights. Then the city is set up for each profession in profiles.json: neighborhoods
rise with the count that view opens on. Everything comes from the same files the research tools read, so the picture changes when they do.
`install` writes the data the browser animates and a still of the first view, for readers without scripts.
"""
import json
import math
from datetime import date
from html import escape as E
from pathlib import Path

import audiences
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


def said(who, top, unit='addresses'):
    if len(who) > 3:
        return f'{len(who)} neighborhoods tie at {top:,} {unit}'
    if len(who) > 1:
        return f'{", ".join(who[:-1])} and {who[-1]} tie at {top:,} {unit}'
    return f'{who[0]} leads with {top:,} {unit}'


# What each view's columns count. 'line' views keep the homepage's own headline.
SAY = {
    'developers': ('addresses', 'New construction applications, {dates}.'),
    'investors': (None, 'Both kinds of application at one address, {dates}.'),
    'agents': ('addresses', 'Roofs, windows, pools, additions and other improvements, {dates}.'),
    'brokers': ('vacant commercial parcels', '{dates}.'),
    'contractors': (None, 'Where those applications were filed, {dates}.'),
    'design': ('addresses', 'Dock, boatlift, seawall and piling applications, {dates}.'),
    'land-use': ('parcels in early planning', 'Requests to the city’s planning department, {dates}.'),
}


def scenes(data, found, views, near):
    """One picture per view, in the page's own order. A view without a sound finding keeps the week's lights and its promise."""
    week = found['filings.7']
    if not week['usable'] or not data['week']:
        return []
    everyone = audiences.everyone()
    out = [{'key': 'all', 'tab': everyone['tab'], 'label': everyone['label'], 'line': f'{week["located"]:,} filings mapped citywide', 'note': f'Each light marks a place with permit filings, {D.dates(*D.window(data, 7))}.',
            'link': '/research/?heat=on#data-room-live-map', 'counts': []}]
    for key, (spec, got) in views.items():
        scene = {'key': key, 'tab': spec['tab'], 'label': spec['label'], 'line': spec['promise'].rstrip('.'), 'note': '', 'link': f'/research/?view={key}' + (f'&days={got["days"]}' if got and got.get('days') else '') + '#neighborhoods', 'counts': []}
        if spec['home'] == 'nearby' and near['count']:
            scene |= {'line': f'{near["count"]:,} {"filing" if near["count"] == 1 else "filings"} within a mile of {near["place"]}', 'note': f'Check the mile around your own address. {near["dates"]}.', 'link': '/nearby/' + near['view'], 'ring': [round(v) for v in (*near['at'], near['mile'])]}
        elif got and got['counts']:
            unit, note = SAY[key]
            who, top = findings.leaders(data, got['counts'])
            if spec['home'] == 'work':  # Open the tool on the kind of work the headline names.
                scene['link'] = scene['link'].replace('&days', f'&layer={got["ask"]["layer"]}&days')
            dates = got['dates'].removeprefix('Fort Lauderdale, ')
            if key == 'land-use':
                plans = data['fixed']['plans']
                dates = D.dates(date.fromisoformat(plans['from']), date.fromisoformat(plans['through']))
            scene |= {'line': said(who, top, unit) if unit else got['head'], 'note': note.format(dates=dates), 'counts': [got['counts'].get(i, 0) for i in range(len(data['areas']))]}
        out.append(scene)
    return out


def model(root, data, found, views, near):
    spots = {r['official']: r for r in json.loads((root / snapshots.ASSETS / 'atlas-20261212.json').read_text())}
    rows = [spots[name] for name in data['areas']]
    pts = [tuple(map(float, p.split(','))) for r in rows for p in r['path'].replace('M', ' ').replace('Z', ' ').split()]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return {'middle': [round((min(xs) + max(xs)) / 2), round((min(ys) + max(ys)) / 2)], 'turn': TURN, 'lean': LEAN, 'tall': TALL, 'reach': REACH,
            'areas': [[D.short(r['name']), r['x'], r['y'], r['path']] for r in rows], 'scenes': scenes(data, found, views, near), 'week': data['week']}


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
    if not first['counts']:
        for x, y, n in made['week']:
            px, py = place(made, x, y)
            up, size = 22 + 34 * math.sqrt(n), 11 + 6 * min(4, math.sqrt(n))
            body.append(f'<path d="M{px:.0f} {py:.0f}v{-up:.0f}" stroke="#72e6dc" stroke-opacity=".4" stroke-width="2.5"/><circle cx="{px:.0f}" cy="{py - up:.0f}" r="{size:.0f}" fill="url(#g)"/>')
    r = made['reach']
    fade = '<radialGradient id="g"><stop offset="0" stop-color="#e8fffc"/><stop offset=".3" stop-color="#72e6dc" stop-opacity=".7"/><stop offset="1" stop-color="#72e6dc" stop-opacity="0"/></radialGradient><radialGradient id="f"><stop offset=".45" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>'
    ground = f'<mask id="m"><ellipse cx="0" cy="0" rx="{r}" ry="{r * lean}" fill="url(#f)"/></mask><g mask="url(#m)"><g transform="{floor}">{made["ground"]}</g></g>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1000 -640 2000 1200" width="1200" height="720"><defs>{fade}{shapes}</defs>'
            f'<rect x="-1000" y="-640" width="2000" height="1200" fill="#04111e"/>{ground}{"".join(body)}</svg>\n')


def install(root, data, found, views, near):
    root = Path(root)
    made = model(root, data, found, views, near)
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
    tabs = ''.join(f'<button type="button" value="{s["key"]}" aria-label="{E(s["label"])}" aria-pressed="{"true" if s is first else "false"}">{E(s["tab"])}</button>' for s in made['scenes'])
    bar = (f'<div class="wrap city-bar"><p class="city-say"><a href="{E(first["link"], quote=True)}">{E(first["line"])}</a><small>{E(first["note"])}</small></p>'
           f'<div class="city-views" hidden><h2 id="city-ask">Choose your view</h2><div class="city-tabs" role="group" aria-labelledby="city-ask">{tabs}</div><button type="button" class="city-stop" aria-label="Pause the picture"><i></i></button></div></div>')
    return picture, bar
