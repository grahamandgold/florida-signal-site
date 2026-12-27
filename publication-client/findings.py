"""Every recurring number and headline, worked out once from the daily file.

The homepage, the Research page and findings.json all read this. GrahamFetch and any graphic, newsletter or script
should read findings.json instead of counting again. No AI and no hand-typed names, dates or counts.
"""
from datetime import date, timedelta

import research_data as D

FILE = 'findings.json'
PERIODS = (7, 30, 90, 180)
# label, what one address has, the plural used in a sentence
WORK = {
    'build': ('New construction', 'new construction applications', 'New construction applications'),
    'demo': ('Demolition', 'demolition applications', 'Demolition applications'),
    'alter': ('Alterations', 'alteration applications', 'Alteration applications'),
    'addition': ('Additions', 'addition applications', 'Addition applications'),
    'pool': ('Pools and spas', 'pool, spa or fountain applications', 'Pool and spa applications'),
    'dock': ('Docks and seawalls', 'dock, boatlift, seawall or piling applications', 'Dock and seawall applications'),
    'window': ('Windows and doors', 'window or door applications', 'Window and door applications'),
    'roof': ('Re-roofing', 're-roofing applications', 'Re-roofing applications'),
    'shutter': ('Shutters', 'shutter applications', 'Shutter applications'),
    'generator': ('Generators', 'generator applications', 'Generator applications'),
}
MARKET = ('build', 'demo', 'alter', 'pool', 'dock')  # The types on the homepage chart.
WORDS = ('no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine')


def word(n):
    return WORDS[n] if n < 10 else f'{n:,}'


def cap(text):
    return text[:1].upper() + text[1:]


def names(items):
    return items[0] if len(items) == 1 else ', '.join(items[:-1]) + ' and ' + items[-1]


def leaders(data, counts):
    """Everyone tied for first, by short name, and the count."""
    top = max(counts.values(), default=0)
    return sorted(D.short(data['areas'][i]) for i, n in counts.items() if n == top and top), top


def applications(data, layer, days):
    start, end = D.window(data, days)
    label, noun, plural = WORK[layer]
    got, prior = D.tally(data, layer, start, end), D.compare(data, layer, start, end)
    now, before = got['applications'], prior['before']
    first = start - timedelta(days)
    gap = next((g for g in data['gaps'].get(layer, []) if g[0] <= end.isoformat() and g[1] >= first.isoformat()), None)
    short = next((g for g in data['gaps'].get(layer, []) if g[0] <= end.isoformat() and g[1] >= start.isoformat()), None)
    who, top = leaders(data, got['areas'])
    period = D.dates(start, end)
    if not top:
        headline = f'No neighborhood had {noun} on record, {period}.'
    elif len(who) > 4:
        headline = f'{len(who)} neighborhoods tied for the most addresses with {noun}: {top}, {period}.'
    else:
        headline = f'{names(who)} {"had" if len(who) == 1 else "tied for"} the most addresses with {noun}: {top}{" each" if len(who) > 1 else ""}, {period}.'
    order = sorted(got['areas'].items(), key=lambda x: (-x[1], D.short(data['areas'][x[0]])))
    # Missing records inside the period make the count itself low, so nothing about it can be a headline.
    hold = 'City records are missing from these dates, so the count is low.' if short else 'Too few to be a finding.' if now < 5 else ''
    return {
        'id': f'applications.{layer}.{days}', 'label': label, 'basis': 'applications, each counted once', 'days': days,
        'from': start.isoformat(), 'through': end.isoformat(), 'applications': now, 'addresses': got['addresses'],
        'before': before if prior['reason'] != 'early' else None, 'before_from': first.isoformat(), 'before_through': (start - timedelta(1)).isoformat(),
        'comparable': not prior['reason'], 'change_percent': D.percent(now, before) if not prior['reason'] else None,
        'change': D.sentence(now, prior, start, end, gap), 'headline': headline, 'leaders': who, 'leader_addresses': top,
        'ranking': [{'name': D.short(data['areas'][i]), 'addresses': n} for i, n in order[:5]],
        'usable': not hold, 'hold': hold, 'link': f'/research/?layer={layer}&days={days}#neighborhoods',
    }


def market(data, days=30):
    """The homepage chart. A type with missing records in either period is left out, not estimated."""
    rows = [f for f in (applications(data, k, days) for k in MARKET) if f['comparable']]
    if len(rows) < 3:
        return None
    big = max(rows, key=lambda f: abs(f['applications'] - f['before']))
    now, before = big['applications'], big['before']
    turn = 'held at' if now == before else 'rose to' if now > before else 'fell to'
    layer = big['id'].split('.')[1]
    return {
        'id': f'market.{days}', 'label': 'Biggest change', 'basis': 'applications, each counted once', 'days': days, 'from': big['from'], 'through': big['through'],
        'headline': f'{WORK[layer][2]} {turn} {now:,}' + ('' if now == before else f' from {before:,}'), 'before_from': big['before_from'], 'before_through': big['before_through'],
        'layer': layer, 'rows': [{'layer': f['id'].split('.')[1], 'label': f['label'], 'applications': f['applications'], 'before': f['before']} for f in rows],
        'usable': max(now, before) >= 10, 'hold': '' if max(now, before) >= 10 else 'Too few to be a finding.', 'link': '/research/#today',
    }


def filings(data, days):
    start, end = D.window(data, days)
    total, placed = D.filings(data, start, end), D.filings(data, start, end, 'mapped')
    return {'id': f'filings.{days}', 'label': 'All filings', 'basis': 'every record in the city permit system, including revisions and contractor paperwork', 'days': days,
            'from': start.isoformat(), 'through': end.isoformat(), 'filings': total, 'located': placed,
            'headline': f'Fort Lauderdale’s permit system logged {total:,} filings, {D.dates(start, end)}. {placed:,} have a location.',
            'usable': total > 0, 'hold': '' if total else 'No filings on record for these dates.', 'link': '/research/?heat=on#data-room-live-map'}


def rebuilds(data, days=90):
    start, end = D.window(data, days)
    got = D.both(data, 'build', 'demo', start, end)
    n = got['addresses']
    who, top = leaders(data, got['areas'])
    return {'id': f'both.{days}', 'label': 'Demolition and new construction', 'basis': 'addresses with both kinds of application', 'days': days, 'from': start.isoformat(), 'through': end.isoformat(),
            'addresses': n, 'construction': D.tally(data, 'build', start, end)['addresses'], 'demolition': D.tally(data, 'demo', start, end)['addresses'],
            'leaders': who, 'leader_addresses': top,
            'headline': f'{cap(word(n))} {"address has" if n == 1 else "addresses have"} both demolition and construction filings' if n else 'No address had both demolition and construction filings',
            'limits': 'The two filings may cover different work.', 'usable': n > 0, 'hold': '' if n else 'None on record for these dates.', 'link': '/research/?layer=paired&days=90#neighborhoods'}


def held(data, rows):
    """Planning and impact findings, from counts with their own dates. `rows` are the reviewed neighborhood rows."""
    fixed = data.get('fixed')
    if not fixed:
        return []
    plans, impact, land = fixed['plans'], fixed['impact'], fixed['land']
    early = {r['official'].strip(): [r['plans'], r['overlap']] for r in rows} if 'areas' not in plans else plans['areas']
    plots = {r['official'].strip(): r['vc'] for r in rows} if 'areas' not in land else {k: v[2] for k, v in land['areas'].items()}
    window = {r['official'].strip(): r['impact'] for r in rows} if 'areas' not in impact else {k: v[1] for k, v in impact['areas'].items()}
    out = []
    span = lambda f: D.dates(date.fromisoformat(f['from']), date.fromisoformat(f['through']))
    old = lambda f: (date.fromisoformat(data['through']) - date.fromisoformat(f['through'])).days > 10
    late = lambda f: f"These counts stop on {D.ap(date.fromisoformat(f['through']))}." if old(f) else ''
    lead = max(early, key=lambda k: (early[k][1], early[k][0], k), default=None)
    if lead and early[lead][1] and plots.get(lead):
        n, m = early[lead]
        when = date.fromisoformat(land['through'])
        month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][when.month - 1]
        out.append({'id': 'planning.vacant', 'label': 'Development plans on vacant commercial land', 'basis': 'parcels tied to early planning requests', 'from': plans['from'], 'through': plans['through'],
                    'area': D.short(lead), 'parcels': n, 'on_vacant': m, 'vacant': plots[lead], 'period': span(plans),
                    'headline': f'City planners received early requests tied to {word(n)} {D.short(lead)} parcel{"" if n == 1 else "s"}.',
                    'detail': f'{cap(word(m))} of them {"was" if m == 1 else "were"} among the {plots[lead]:,} classified as vacant commercial land in {month}.',
                    'limits': 'A request is a first conversation with the city, not an approval.', 'usable': not old(plans), 'hold': late(plans), 'link': '/research/?layer=plans#neighborhoods'})
    top = max(window, key=lambda k: (window[k], k), default=None)
    if top and impact['described']:
        share = D.math.floor(100 * impact['mention'] / impact['described'] + .5)
        out.append({'id': 'impact.mentions', 'label': 'Impact protection in window and door filings', 'basis': 'applications whose description says “impact”', 'from': impact['from'], 'through': impact['through'], 'period': span(impact),
                    **{k: impact[k] for k in ('applications', 'described', 'mention', 'addresses')}, 'area': D.short(top),
                    'headline': f'{impact["mention"]:,} of {impact["described"]:,} described window and door applications mention impact protection.', 'detail': f'That’s {share}%. The wording alone can’t show what was installed.',
                    'limits': 'The wording alone can’t show what was installed.', 'usable': not old(impact), 'hold': late(impact), 'link': '/research/?layer=impact#neighborhoods'})
    return out


def usual(data):
    """The last seven days beside the middle of the eight weeks before, for spotting a drop."""
    n = len(data['filings'])
    weeks = [sum(data['filings'][n - 7 * k - 7:n - 7 * k]) for k in range(9) if n - 7 * k - 7 >= 0]
    return weeks[0], int(D.median(weeks[1:])) if len(weeks) > 4 else None


def build(data, rows, now):
    found = [applications(data, k, d) for d in PERIODS for k in WORK] + [f for f in (market(data, d) for d in PERIODS) if f]
    found += [filings(data, d) for d in PERIODS] + [rebuilds(data)] + held(data, rows)
    return {'version': 1, 'city': 'Fort Lauderdale', 'county': 'Broward', 'digest': D.digest(data), 'through': data['through'], 'collected': data['collected'], 'built': data['built'],
            'next': D.upcoming(now), 'source': 'City of Fort Lauderdale permit records',
            'rules': ['Use a finding only when usable is true.', 'Say “applications,” never permits issued, work started or projects finished.',
                      'Give the dates with every number.', 'State a change only with the wording in change.', 'Never read a missing finding as zero.'],
            'missing': data['gaps'], 'findings': found}


def index(result):
    return {f['id']: f for f in result['findings']}
