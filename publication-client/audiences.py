"""Who the research tools can be set up for, and what the homepage shows each of them.

profiles.json holds the names, reasons and links once. The Research page reads the same file. Every count, map,
name and date here comes from the daily data file, so nothing needs editing when the numbers move.
"""
import json
from datetime import date
from html import escape as E
from pathlib import Path

import findings
import research_data as D
import snapshots


HOME = ('roof', 'window', 'pool', 'addition', 'shutter', 'generator')  # Same list as the Research page's improvement layer.
NOUN = {'home': 'improvement applications'}
DECIDES = ('City Commission', 'City Council', 'County Commission', 'Planning', 'Development Review', 'Zoning')


def load():
    data = json.loads(Path(__file__).with_name('profiles.json').read_text())
    return {k: v for k, v in data.items() if k != 'about'}


def everyone():
    return json.loads(Path(__file__).with_name('profiles.json').read_text())['all']


def count(n, one='address', many='addresses'):
    return f'{n:,} {one if n == 1 else many}'


def improvements(data, start, end):
    """Addresses with any improvement application, each counted once."""
    base = date.fromisoformat(data['from'])
    a, b, kinds = (start - base).days, (end - base).days, {data['layers'].index(k) for k in HOME}
    areas = {}
    for day, kind, place, *found in data['applications']:
        if kind in kinds and a <= day <= b and place >= 0:
            for i in found:
                areas.setdefault(i, set()).add(place)
    return {i: len(v) for i, v in areas.items()}


def whole(data, layers, start, end):
    """True when no city records are missing from these dates."""
    return not any(a <= end.isoformat() and b >= start.isoformat() for k in layers for a, b in data['gaps'].get(k, []))


def period(data, layers):
    """The last 90 days, or the last 30 when records are missing from the longer window."""
    for days in (90, 30):
        start, end = D.window(data, days)
        if whole(data, layers, start, end):
            return days, start, end
    return None


def link(href):
    return ('/research/' + href) if href.startswith(('?', '#')) else href


def bars(rows, view):
    top = max((n for _, n, _ in rows), default=1) or 1
    return '<ol class="fy-bars">' + ''.join(
        f'<li><a{" data-top" if n == top else ""} href="/research/?view={view}&amp;{E(q)}#neighborhoods"><b>{E(name)}</b><i style="--n:{100 * n / top:.1f}%"></i><span>{n:,}</span></a></li>' for name, n, q in rows) + '</ol>'


def meetings(rows):
    """The next three. The browser drops each one once it has started."""
    return '<ul class="fy-meet">' + ''.join(
        f'<li data-until="{E(r["starts_at"] or r["date"])}"><b><mark>{E(r["government"])}</mark> {E(r["title"])}</b><span>{E(r["when"])}</span></li>' for r in rows[:3]) + '</ul>'


def lead(view, spec, data, land, near, calendar, found):
    """Heading, date line, sentence, chart, and the counts behind the map. None leaves the view without a finding."""
    kind = spec['home']
    areas, names = data['areas'], lambda counts: [(D.short(areas[i]), n) for i, n in sorted(counts.items(), key=lambda x: (-x[1], D.short(areas[x[0]])))]
    if kind == 'nearby':
        return {'head': f'{near["count"]:,} permit {"filing" if near["count"] == 1 else "filings"} within a mile of {near["place"]} in a week', 'dates': near['dates'], 'body': meetings(calendar), 'sub': 'Next public meetings' if calendar else '', 'counts': None}
    if kind == 'meetings':
        rows = [r for r in calendar if any(w in r['title'] for w in DECIDES)]
        if not rows:
            return None
        plans = data['fixed']['plans']
        return {'head': 'The next public meetings on development', 'dates': '', 'body': meetings(rows), 'sub': '', 'counts': land['plans'],
                'map': 'Map: parcels with early planning requests, ' + D.dates(date.fromisoformat(plans['from']), date.fromisoformat(plans['through'])) + '.'}
    if kind == 'vc':
        rows = names(land['vc'])
        top = rows[0]
        return {'head': f'{top[0]} has the most vacant commercial parcels: {top[1]:,}', 'dates': 'County land records, ' + D.ap(date.fromisoformat(data['fixed']['land']['through'])), 'counts': land['vc'],
                'body': bars([(n, c, 'layer=vc&area=' + snapshots.quote(n)) for n, c in rows[:5]], view), 'sub': 'Parcels by neighborhood'}
    if kind == 'work':
        span = period(data, data['layers'])
        if not span:
            return None
        days, start, end = span
        rows = sorted(((findings.WORK[k][0], D.tally(data, k, start, end)['applications'], k) for k in data['layers']), key=lambda r: -r[1])
        name, n, k = rows[0]
        return {'ask': {'layer': k, 'from': start.isoformat(), 'to': end.isoformat(), 'applications': n, 'addresses': D.tally(data, k, start, end)['addresses']}, 'days': days, 'head': f'{name} leads, with {n:,} applications', 'dates': 'Fort Lauderdale, ' + D.dates(start, end), 'counts': D.tally(data, k, start, end)['areas'],
                'body': bars([(a, b, f'layer={c}&days={days}') for a, b, c in rows[:5]], view), 'sub': 'Applications by type of work', 'map': f'Map: {name.lower()} by neighborhood.'}
    layers = HOME if kind == 'home' else ('build', 'demo') if kind == 'paired' else (kind,)
    span = period(data, layers)
    if not span:
        return None
    days, start, end = span
    got = improvements(data, start, end) if kind == 'home' else D.both(data, 'build', 'demo', start, end)['areas'] if kind == 'paired' else D.tally(data, kind, start, end)['areas']
    rows = names(got)
    if not rows:
        return None
    who, top = findings.leaders(data, got)
    if kind == 'paired':
        f = found['both.90']
        if not f['usable'] or days != 90:
            return None
        head = f['headline']
    elif len(who) > 3:
        head = f'{len(who)} neighborhoods are tied for the most {NOUN.get(kind) or findings.WORK[kind][1]}'
    else:
        head = f'{findings.names(who)} {"has" if len(who) == 1 else "are tied for"} the most {NOUN.get(kind) or findings.WORK[kind][1]}: {count(top)}{" each" if len(who) > 1 else ""}'
    f = found.get(f'applications.{kind}.{days}')
    ask = {'layer': kind, 'from': start.isoformat(), 'to': end.isoformat()}
    if kind == 'home':
        ask['applications'] = sum(D.tally(data, k, start, end)['applications'] for k in HOME)
    elif kind == 'paired':
        ask['addresses'] = found['both.90']['addresses']
    elif f:
        ask |= {'applications': f['applications'], 'addresses': f['addresses']}
    return {'ask': ask, 'days': days, 'head': head, 'dates': 'Fort Lauderdale, ' + D.dates(start, end), 'counts': got, 'sub': 'Addresses by neighborhood',
            'body': bars([(n, c, f'layer={kind}&days={days}&area=' + snapshots.quote(n)) for n, c in rows[:5]], view), 'note': f'Citywide, {f["applications"]:,} applications. {f["change"]}' if f and f['comparable'] else ''}


def leads(root, data, near, calendar):
    """Each view's finding, or None when there isn't a sound one. The homepage and the Intelligence opening share these."""
    root = Path(root)
    rows = json.loads((root / snapshots.ASSETS / 'atlas-20261212.json').read_text())
    place = {r['official'].strip(): i for i, name in enumerate(data['areas']) for r in rows if r['official'].strip() == name.strip()}
    fixed = data['fixed']
    land = {'plans': {place[r['official'].strip()]: r['plans'] for r in rows if r['plans'] and r['official'].strip() in place}, 'vc': {place[r['official'].strip()]: r['vc'] for r in rows if r['vc'] and r['official'].strip() in place}}
    if 'areas' in fixed['plans']:
        land['plans'] = {place[k.strip()]: v[0] for k, v in fixed['plans']['areas'].items() if v[0] and k.strip() in place}
    if 'areas' in fixed['land']:
        land['vc'] = {place[k.strip()]: v[2] for k, v in fixed['land']['areas'].items() if v[2] and k.strip() in place}
    found = findings.index(json.loads((root / findings.FILE).read_text()))
    return {key: (spec, lead(key, spec, data, land, near, calendar, found)) for key, spec in load().items() if key != 'all'}


def section(root, data, near, made):
    """The homepage's 'Choose your view' block, with one drawn map per view."""
    root = Path(root)
    rows = json.loads((root / snapshots.ASSETS / 'atlas-20261212.json').read_text())
    tabs, panels = [], []
    for key, (spec, got) in made.items():
        # The tool opens on the same dates the finding used.
        same = f'/research/?view={key}' + (f'&days={got["days"]}' if got and got.get('days') else '') + '#neighborhoods'
        on = not tabs
        tabs.append(f'<button type="button" role="tab" id="fy-tab-{key}" aria-controls="fy-{key}" aria-selected="{"true" if on else "false"}"{"" if on else " tabindex=-1"} data-view="{key}">{E(spec.get("short") or spec["label"])}</button>')
        if got and got['counts']:
            image = f'you-{key}.svg'
            (root / snapshots.OUT / image).write_text(snapshots.neighborhoods(root, data, got['counts'], max(got['counts'].values()), rows))
            picture, size, target = image, (640, 400), same
        else:
            picture, size, target = 'nearby.svg', (640, 400), '/nearby/' + near['view']
        text, href = (spec.get('open') or ['Open the ' + {'agents': 'agent', 'brokers': 'broker', 'contractors': 'contractor', 'developers': 'developer', 'investors': 'investor', 'design': 'design', 'land-use': 'land-use'}[key] + ' view', same])
        body = ''
        if got:
            body = (f'<p class="fy-dates">{E(got["dates"])}</p>' if got['dates'] else '') + f'<h3>{E(got["head"])}</h3>' + (f'<p class="fy-note">{E(got["note"])}</p>' if got.get('note') else '') + (f'<p class="fy-sub">{E(got["sub"])}</p>' if got['sub'] else '') + got['body']
        else:
            body = f'<h3>{E(spec["label"])}</h3>'
        tools = ''.join(f'<li><a href="{E(link(h))}"><b>{E(t)}</b><span>{E(n)}</span></a></li>' for t, h, n in spec['also'])
        see = ''
        if got and got.get('ask'):
            n = got['ask'].get('applications') or got['ask'].get('addresses')
            word = 'application' if got['ask'].get('applications') else 'address'
            see = f'<p class="fy-see"><a href="{E(same)}" data-records="{E(json.dumps(got["ask"]))}">See the {n:,} {word}{"" if n == 1 else "s" if word == "application" else "es"} behind this</a></p>'
        cap = f'<figcaption>{E(got["map"])}</figcaption>' if got and got.get('map') else ''
        panels.append(f'''<section role="tabpanel" id="fy-{key}" aria-labelledby="fy-tab-{key}" class="fy-panel"{"" if on else " hidden"}>
<div class="fy-top"><figure><a href="{E(target)}" tabindex="-1" aria-hidden="true"><img alt="" src="/{snapshots.OUT}{picture}" width="{size[0]}" height="{size[1]}" loading="lazy" decoding="async"/></a>{cap}</figure>
<div class="fy-find">{body}</div></div>
{see}<p class="fy-why"><b>{E(spec["promise"])}</b> {E(spec["why"])}</p>
<ul class="fy-tools">{tools}</ul>
<p class="fy-open"><a class="btn" href="{E(href)}">{E(text)}</a></p></section>''')
    return f'''<div class="foryou" id="for-you" data-foryou=""><div class="fy-head"><h2 id="fy-title">Choose your view</h2><p>The same public records, set up for the work you do. Free, with no account.</p></div>
<div class="fy-tabs" role="tablist" aria-labelledby="fy-title">{''.join(tabs)}</div>
{''.join(panels)}</div>'''
