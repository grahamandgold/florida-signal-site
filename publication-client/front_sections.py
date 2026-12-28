"""The homepage parts that change with the day: the meetings ticker, the week in filings, the stories being followed, recent decisions and the sunrise picture.

Each one is built from the signed stories, the meeting calendar or the daily records. A part with nothing current to say is left out.
"""
import json
from datetime import date, datetime, timedelta
from html import escape as E
from pathlib import Path

import audiences
import findings
import research_data as D

HERE = Path(__file__).parent
DECISIONS = {k: v for k, v in json.loads((HERE / 'decisions.json').read_text()).items() if k != 'about'}
SCENE = json.loads((HERE / 'scene.json').read_text())
WEEKDAYS = ('Mon.', 'Tue.', 'Wed.', 'Thu.', 'Fri.', 'Sat.', 'Sun.')
WEEK = ('build', 'demo', 'dock', 'roof', 'window', 'pool')
EMBLEM = '<svg class="mark" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="M67.4 48.9L59.3 56.4L59.3 74.3L59.8 75.2L66.6 81.8L67.3 82.3L67.8 82.3L67.8 48.9zM3.0 4.0L2.5 5.2L2.6 6.2L4.8 9.0L4.7 13.5L5.1 14.4L5.9 14.9L6.5 14.9L10.5 13.8L14.9 13.1L18.6 13.1L21.1 13.7L22.1 14.2L23.8 15.7L26.3 16.8L28.5 18.4L31.0 21.0L31.2 21.7L31.2 23.2L31.8 23.9L34.0 23.8L37.2 23.0L40.5 20.6L43.5 19.6L44.7 19.6L46.4 20.0L49.2 21.8L51.5 24.3L54.3 29.2L57.0 31.5L58.3 34.2L58.5 35.3L58.4 38.8L56.7 44.1L56.3 46.5L56.6 49.6L57.2 51.1L58.3 52.5L58.8 52.5L68.2 43.8L68.3 38.7L80.1 27.8L80.2 42.9L91.1 53.7L91.1 87.9L91.6 87.9L92.6 86.9L93.8 85.3L94.4 83.7L94.5 79.6L95.5 77.0L96.8 71.5L97.4 66.8L97.4 63.7L97.1 61.9L96.5 60.1L92.1 51.7L89.4 45.3L88.7 42.7L88.7 40.9L89.0 39.7L88.8 37.9L83.6 29.7L80.3 22.6L78.1 16.3L76.9 11.2L76.5 8.1L76.0 7.3L75.2 6.9L72.3 6.4L69.1 6.2L68.4 6.6L67.8 7.4L67.7 9.3L67.4 9.6L51.9 8.1L38.9 7.6L38.3 7.1L37.6 3.8L36.5 3.1L4.7 3.1L3.7 3.4z"/><path d="M77.7 34.0L70.6 40.4L70.6 85.0L75.2 87.9L76.5 89.2L77.7 91.1L78.1 91.1L78.1 34.0z"/><path d="M81.2 47.7L80.8 47.7L80.8 93.3L79.2 94.3L76.5 95.4L75.6 96.0L75.9 96.7L76.8 96.9L80.3 96.5L83.0 95.6L86.5 93.5L88.7 91.2L88.7 55.1z"/></svg>'
RECENT = 45  # Days a decision stays on the homepage.
TV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18v13H3zM8 3l4 4 4-4"/><path class="play" d="M10.300 10.800v5.400l4.500-2.700z"/></svg>'
PAPER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/></svg>'


def decision(article):
    """The checked outcome for this exact revision, or nothing."""
    found = DECISIONS.get(article['article_id'])
    return found if found and found['revision'] == article['revision_id'] else None


def result(article):
    found = decision(article)
    return found if found and found.get('result') else None


def tag(found):
    import front_page
    return f'{found["result"]} {front_page.ap(date.fromisoformat(found["date"]))}'


# ---- meetings
def when(row):
    import meeting_snapshot
    return f'{WEEKDAYS[date.fromisoformat(row["date"]).weekday()]}, {meeting_snapshot.when_label(row)}'


def ticker(calendar):
    """The next eight meetings with a set time. The browser shows one at a time and drops each one as it passes."""
    rows = [m for m in calendar if m['starts_at'] and 'workshop' not in m['title'].lower()][:8]
    if not rows:
        return ''
    items = []
    for i, m in enumerate(rows):
        name = f'{m["government"]} {m["title"]}'
        watch = f'<a class="tk-watch" href="{E(m["watch_url"], quote=True)}" target="_blank" rel="noopener" aria-label="Watch live: {E(name, quote=True)}">{TV}Watch live</a>' if m.get('watch_url') else ''
        paper = m.get('agenda_url') if m.get('agenda_available') else m.get('details_url')
        agenda = f'<a href="{E(paper, quote=True)}" target="_blank" rel="noopener" aria-label="Agenda: {E(name, quote=True)}">{PAPER}Agenda</a>' if paper else ''
        items.append(f'<li data-starts-at="{E(m["starts_at"])}" data-date="{E(m["date"])}" data-verified-at="{E(m["verified_at"])}" data-valid-days="{m["valid_days"]}"{" data-watch" if watch else ""}{" hidden" if i else ""}>'
                     f'<b class="tk-when">{E(when(m))}</b><a class="tk-what" href="/meetings/">{E(name)}</a><span class="tk-do">{watch}{agenda}</span></li>')
    arrow = lambda key, label, path: f'<button type="button" data-tk="{key}" aria-label="{label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="{path}"/></svg></button>'
    return ('<section class="ticker" data-ticker aria-label="Next public meetings we’re tracking"><div class="wrap"><strong class="tk-name">Up Next</strong>'
            f'<ul class="tk-list">{"".join(items)}</ul><div class="tk-go" hidden>{arrow("back", "Previous meeting", "M15 5l-7 7 7 7")}{arrow("next", "Next meeting", "M9 5l7 7-7 7")}'
            '<button type="button" data-tk="pause" aria-pressed="false" aria-label="Pause the list"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="on" d="M9 6v12M15 6v12"/><path class="off" d="M8 5l11 7-11 7z"/></svg></button></div></div></section>')


# ---- the week in filings
def week(data, found, stories):
    """Counts for the last seven full days. It makes no comparison with another week."""
    import front_page
    start, end = D.window(data, 7)
    span = f'{front_page.ap(start)}–{end.day}' if start.month == end.month else f'{front_page.ap(start)} – {front_page.ap(end)}'
    ask = lambda layer, n: E(json.dumps({'layer': layer, 'from': start.isoformat(), 'to': end.isoformat(), 'applications': n}), quote=True)
    kinds = [(k, D.tally(data, k, start, end)['applications']) for k in WEEK if audiences.whole(data, (k,), start, end)]
    top = max((n for _, n in kinds), default=0) or 1
    bars = ''.join(f'<li><a href="/research/?layer={k}&amp;days=7#neighborhoods" data-records="{ask(k, n)}"><b>{findings.WORK[k][0]}</b><i style="--n:{100 * n / top:.1f}%"></i><span>{n:,}</span></a></li>' for k, n in kinds)
    follow = following(stories)
    total = f'<a href="/research/?heat=on#data-room-live-map" data-records="{ask("all", found["filings"])}">{found["filings"]:,} permit filings</a>'
    return f'''<section class="band navy changed" id="week" data-through="{data['through']}" data-until="{(end + timedelta(days=5)).isoformat()}">{EMBLEM}<div class="wrap">
<h2>What changed this week</h2><p class="dek">The City of Fort Lauderdale logged {total} {span}. We could place {found['located']:,} of them on the map.</p>
<div class="changed-grid{'' if follow else ' alone'}"><div><h3>By type of work</h3><ul class="kinds">{bars}</ul><p class="scope">These are applications, not approvals. Most of these counts are too small to call a trend. <a class="pass-on" href="/graphics/permits-by-type/">Share this graphic</a></p></div>{follow}</div></div></section>'''


def following(stories):
    """Stories with a checked decision, newest first, then those still waiting."""
    order = list(DECISIONS)
    known = [(a, decision(a)) for a in sorted((a for a in stories if decision(a)), key=lambda a: order.index(a['article_id']))]
    settled = sorted((x for x in known if x[1].get('result')), key=lambda x: x[1]['date'], reverse=True)
    rows = (settled[:4] + [x for x in known if x[1].get('waiting')])[:5]
    if len(rows) < 2:
        return ''
    import front_page
    line = lambda a, d: (f'<span class="stamp">{E(tag(d))}</span> Next: {E(d["next"])}' if d.get('result') else f'<span class="stamp wait">Waiting</span> Watching for {E(d["waiting"])}')
    return '<div><h3>Stories we’re following</h3><ul class="follow">' + ''.join(
        f'<li><p>{line(a, d)}</p><a href="{E(a["canonical_path"], quote=True)}">{E(front_page.name(a))}</a></li>' for a, d in rows) + '</ul></div>'


# ---- decisions
def featured(stories, today):
    """The three decisions with a reviewed picture. Fewer than three and the section stays off the page."""
    rows = sorted(((result(a)['picture'], a) for a in stories if result(a) and result(a).get('picture') and today - date.fromisoformat(result(a)['date']) <= timedelta(days=RECENT)), key=lambda x: x[0])
    return [a for _, a in rows[:3]] if len(rows) >= 3 else []


def decided(rows, cards, today):
    if not rows:
        return ''
    days = [date.fromisoformat(result(a)['date']) for a in rows]
    title = 'Decided this month' if all((d.year, d.month) == (today.year, today.month) for d in days) else 'Recent decisions'
    out = []
    for i, a in enumerate(rows):
        src, alt, sizes = cards.picture(a)
        path = E(a['canonical_path'], quote=True)
        out.append(f'<article class="settled{" big" if not i else ""}" data-revision-id="{a["revision_id"]}"><a href="{path}" tabindex="-1"><img src="{src}"{sizes} alt="{alt}" width="1200" height="660" loading="lazy" decoding="async"/></a><p><span class="stamp">{E(tag(result(a)))}</span></p><h3><a href="{path}">{cards.title(a)}</a></h3><p class="dek">{E(a.get("dek") or "")}</p></article>')
    return f'<section class="band navy decided" id="decided"><div class="wrap"><div class="line"><h2>{title}</h2><a class="more-link" href="/news/">All stories</a></div><div class="settled-grid">{"".join(out)}</div></div></section>'


# ---- the sunrise picture
def scene(data, today):
    """Its counts are drawn into the image, so it runs only while the records still agree with it."""
    start, end = date.fromisoformat(SCENE['from']), date.fromisoformat(SCENE['through'])
    if today > date.fromisoformat(SCENE['expires']) or start < date.fromisoformat(data['from']) or end > date.fromisoformat(data['through']):
        return ''
    got = D.tally(data, SCENE['layer'], start, end)
    short = {D.short(data['areas'][i]): n for i, n in got['areas'].items()}
    if got['applications'] != SCENE['applications'] or any(short.get(k) != n for k, n in SCENE['areas'].items()):
        return ''
    top, most = next(iter(SCENE['areas'].items()))
    if max(short.values()) != most or list(short.values()).count(most) != 1:
        return ''
    says = ', '.join(f'{k} {n}' for k, n in SCENE['areas'].items())
    return f'''<section class="scene navy" id="new-construction"><picture><source media="(max-width:699px)" srcset="/assets/site-20261129/home/sunrise-phone.webp" width="1000" height="1329"/><img src="/assets/site-20261129/home/sunrise.webp" width="2560" height="1350" loading="lazy" decoding="async" alt="Sunrise over Fort Lauderdale. Neighborhoods rise in proportion to new construction applications: {E(says)}."/></picture>
<div class="wrap"><h2>Where new construction is lining up</h2><div><p class="dek">{E(top)} has the most addresses with new construction applications: {most}. Citywide, there were {got['applications']} applications.</p><p><a class="more-link" href="/research/?layer=build&amp;days=90#neighborhoods">See the latest applications</a></p></div></div>
<p class="scene-note wrap">Addresses with new construction applications, {D.dates(start, end)}. Heights are to scale with the counts. <a class="pass-on" href="/graphics/new-construction/">Share the map</a></p></section>'''
