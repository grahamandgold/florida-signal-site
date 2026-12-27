"""Compare the live site with its sources. Read-only, standard library, public addresses only.

Prints the internal health report. With --output it also says whether newer records are waiting (`due`)
and whether something needs a person (`attention`). The data-refresh workflow acts on both.
"""
import argparse
import json
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from html import unescape

import findings
import research_data as D

SITE = 'https://thefloridasignal.com/'
HEALTH = 'https://api.thefloridasignal.com/api/data-health'
ASSETS = 'assets/site-20261129/'
# id in the public health feed, name, what it feeds
SOURCES = [
    ('permits', 'City permit filings', 'Every count, ranking, comparison, map and headline'),
    ('supabase-sync', 'Public record mirror', 'Everything read live in the browser'),
    ('aggregate-snapshot', 'Citywide totals', 'Property values, common filings, contractors'),
    ('meetings', 'City meetings', 'Public meetings'),
    ('faa', 'FAA cases', 'What’s nearby, property lookup'),
    ('pdmr', 'Planning requests', 'Planning layer (waiting on a count feed)'),
    ('fdep', 'Environmental permits', 'Field map only'),
]


def get(path):
    req = urllib.request.Request(path if path.startswith('http') else SITE + path, headers={'User-Agent': 'FloridaSignalRefreshHealth/1.0', 'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read().decode()


def text(html):
    return ' '.join(unescape(re.sub(r'<[^>]+>', '', html)).split())


def slot(html, pattern):
    m = re.search(pattern, html, re.S)
    return text(m[1]) if m else ''


def clock(stamp):
    """Eastern wall time from either an Eastern stamp or a UTC one."""
    t = datetime.fromisoformat(stamp.replace('Z', '+00:00'))
    t = t.astimezone(D.ZONE) if t.tzinfo else t
    return f"{D.ap(t.date(), False)}, {t.hour % 12 or 12}:{t.minute:02d} {'a.m.' if t.hour < 12 else 'p.m.'}"


def examine(now, get=get, read=D.read):
    """Returns {'components': [...], 'sources': [...], 'problems': [...], 'notes': [...], 'due': reason}. Never raises for a bad page."""
    local = now.astimezone(D.ZONE)
    parts, problems, notes, out = [], [], [], {'due': '', 'next': D.upcoming(now)}

    def check(name, run):
        try:
            detail = run()
            parts.append((name, 'OK', detail))
            return True
        except Exception as e:  # A report that stops at the first fault hides the rest.
            problems.append(f'{name}: {e if isinstance(e, ValueError) else type(e).__name__}')
            parts.append((name, 'BROKEN', str(e) if isinstance(e, ValueError) else type(e).__name__))
            return False

    def need(ok, why):
        if not ok:
            raise ValueError(why)

    files = {}

    def counts():
        files['data'], files['state'] = json.loads(get(D.FILE)), json.loads(get('publication-state.json'))
        data = files['data']
        need(len(data['areas']) == 86 and len(data['filings']) == (date.fromisoformat(data['through']) - D.START).days + 1, 'the counts file is incomplete')
        need(D.digest(data) == files['state']['research']['digest'], 'the counts file isn’t the one the site says it published')
        return f"{sum(data['filings']):,} filings and {len(data['applications']):,} applications, {D.dates(D.START, date.fromisoformat(data['through']))}"

    def shared():
        files['found'] = json.loads(get(findings.FILE))
        need(files['found']['digest'] == D.digest(files['data']), 'the findings and the counts come from different days')
        usable = sum(f['usable'] for f in files['found']['findings'])
        return f"{usable} of {len(files['found']['findings'])} findings usable"

    def single():
        r = json.loads(get(D.RECORD_FILE))
        need(r.get('through') == files['data']['through'], 'the nearby list and the counts come from different days')
        return f"{len(r['permits']):,} applications, {len(r['faa']):,} FAA cases"

    def home():
        html, found = get(''), findings.index(files['found'])
        lead, market = found['applications.build.90'], found.get('market.30')
        need(not lead['usable'] or lead['headline'] == slot(html, r'data-snapshot="neighborhoods">(.*?)</p>'), 'the neighborhood headline doesn’t match the findings')
        need(D.dates(*D.window(files['data'], 7)) in slot(html, r'data-snapshot="heat">(.*?)</p>'), 'the heat preview shows the wrong week')
        need(f'data-through="{files["data"]["through"]}"' in html, 'the homepage map is set to the wrong week')
        need(not market or market['headline'] in html, 'the activity chart headline doesn’t match the findings')
        for name in ('neighborhoods', 'heat', 'nearby'):
            need(len(get(f'{ASSETS}snapshots/{name}.svg')) > 5000, f'the {name} preview is missing')
        return lead['headline']

    def research():
        html, lead = get('research/'), findings.index(files['found'])['applications.build.90']
        need(lead['headline'] == slot(html, r'id="ra-finding">(.*?)</p>'), 'the Research headline doesn’t match the findings')
        return lead['change']

    def live():
        day = files['data']['through']
        rows = [r for i in range(4) for r in read('permits', {'select': 'permit_number', 'applied_date': f'eq.{date.fromisoformat(day) - timedelta(i)}', 'region': 'eq.FTL', 'lat': 'not.is.null', 'limit': 1}, 2)]
        need(rows, 'no located filings came back for the last four full days')
        return 'Records are answering'

    def totals():
        row = read('dashboard_cache', {'select': 'updated_at,payload', 'id': 'eq.1'}, 2)[0]
        p = row['payload']
        need(all(p.get(k) for k in ('valdist', 'ptypes', 'contractors')) and sum(b['n'] for b in p['valdist']) > 0, 'a citywide breakdown is empty')
        age = now - datetime.fromisoformat(row['updated_at'].replace('Z', '+00:00'))
        need(age < timedelta(hours=50), f'the totals are {age.days} days old')
        return f"{p['stats']['permits_total']:,} permit records, updated {clock(row['updated_at'])}"

    def meetings():
        rows = json.loads(get('meetings/calendar.json'))['meetings']
        need(rows and all(m['date'] >= local.date().isoformat() for m in rows), 'a past meeting is still listed' if rows else 'no meetings are listed')
        return f"{len(rows)} dates, next {D.ap(date.fromisoformat(min(m['date'] for m in rows)))}"

    if check('Counts, rankings and comparisons', counts):
        if check('Shared findings', shared):
            check('Homepage previews, map week and headlines', home)
            check('Research headlines', research)
        check('Nearby list and filing timelines', single)
        check('Homepage map, heat map and pins', live)
    check('Property values, filing types, contractors', totals)
    check('Public meetings', meetings)

    state = (files.get('state') or {}).get('research')
    if state:
        try:
            seen = D.newest(local.date())
            out['due'] = D.due(state, seen, now)
            out['imported'], out['published'] = seen, state['collected']
            behind = datetime.fromisoformat(seen) - datetime.fromisoformat(state['collected'])
            waited = local.replace(tzinfo=None) - datetime.fromisoformat(seen)
            if seen > state['collected'] and waited > timedelta(hours=12):
                problems.append(f'New city records from {clock(seen)} still aren’t on the site')
            since = local.replace(tzinfo=None) - datetime.fromisoformat(seen)
            if since > timedelta(hours=40):
                problems.append(f'No new city records since {clock(seen)}')
            out['behind'] = max(0, round(behind.total_seconds() / 3600))
        except (OSError, ValueError, KeyError) as e:
            problems.append(f'The public records didn’t answer: {type(e).__name__}')
        morning = local.strftime(f'%Y-%m-%dT{D.MORNING:02d}:00')
        if local.hour >= 8 and state['built'] < morning:
            problems.append(f"This morning’s refresh hasn’t run. Last one: {clock(state['built'])}")
        out['built'] = state['built']
    if 'data' in files:
        week, normal = findings.usual(files['data'])
        end = date.fromisoformat(files['data']['through'])
        rest = [d for d in (end - timedelta(i) for i in range(7)) if d in D.holidays(d.year) and d.weekday() < 5]
        out['week'], out['normal'] = week, normal
        if normal and week < (.35 if rest else .55) * normal:
            problems.append(f'Filings fell to {week:,} in the last seven full days. A usual week has {normal:,}')
        elif rest:
            notes.append(f'{len(rest)} city {"holiday" if len(rest) == 1 else "holidays"} in the last seven full days')
        if files['data'].get('waiting'):
            notes.append(f"{files['data']['waiting']} recent day(s) held back because the counts look incomplete")
        for key, part in (files['data'].get('fixed') or {}).items():
            notes.append(f"{ {'plans': 'Planning requests', 'impact': 'Impact mentions', 'land': 'Vacant land'}[key] }: counts stop on {D.ap(date.fromisoformat(part['through']))}. Needs the backend count feed")
    sources = []
    try:
        feed = {s['id']: s for s in json.loads(get(HEALTH))['sources']}
        for key, name, feeds in SOURCES:
            s = feed.get(key, {})
            sources.append((name, s.get('status', 'missing'), s.get('event_through'), s.get('fetched_at') or s.get('system_time'), feeds))
        for key in ('permits', 'supabase-sync', 'aggregate-snapshot', 'meetings'):
            if feed.get(key, {}).get('status') not in ('current', 'delayed'):
                problems.append(f"{next(n for k, n, _ in SOURCES if k == key)}: the source monitor says {feed.get(key, {}).get('status', 'missing')}")
    except (OSError, ValueError, KeyError) as e:
        problems.append(f'The source monitor didn’t answer: {type(e).__name__}')
    return {**out, 'components': parts, 'sources': sources, 'problems': problems, 'notes': notes}


def report(r, now):
    lines = [f"## Data refresh: {'needs attention' if r['problems'] else 'healthy'}", '', f"Checked {clock(now.isoformat())} Eastern. "
             + (f"Last refresh: {clock(r['built'])} " if r.get('built') else '') + (f"Newest city import: {clock(r['imported'])} " if r.get('imported') else '') + f"Next refresh by {clock(r['next'])}", '']
    if r['problems']:
        lines += ['**Needs attention**', *(f'- {p}' for p in r['problems']), '']
    if r['due']:
        lines += [f"Waiting to publish: {r['due']}.", '']
    if r.get('normal'):
        lines += [f"Filings in the last seven full days: {r['week']:,}. A usual week: {r['normal']:,}.", '']
    lines += ['| On the site | Status | Detail |', '|---|---|---|', *(f'| {n} | {s} | {d} |' for n, s, d in r['components']), '']
    if r['sources']:
        lines += ['| Source | Status | Records through | Last import | Feeds |', '|---|---|---|---|---|']
        lines += [f"| {n} | {s} | {D.ap(date.fromisoformat(t[:10])) if t else 'Not reported'} | {clock(f) if f else 'Not reported'} | {w} |" for n, s, t, f, w in r['sources']]
    if r['notes']:
        lines += ['', '**Known limits**', *(f'- {n}' for n in r['notes'])]
    return '\n'.join(lines)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--output', help='GITHUB_OUTPUT file')
    a = p.parse_args()
    now = datetime.now(timezone.utc)
    result = examine(now)
    print(report(result, now))
    if a.output:
        with open(a.output, 'a') as f:
            f.write(f"due={'true' if result['due'] else 'false'}\nattention={'true' if result['problems'] else 'false'}\n")


if __name__ == '__main__':
    sys.exit(main())
