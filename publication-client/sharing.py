"""Share buttons for stories, views and graphics, and a page for every graphic worth posting.

Each graphic has its own address, so a post shows the graphic itself. The picture is drawn at release time by share_cards.py
from the same daily files as the page, with its dates and source on it. No tracking code from any social network is loaded.
"""
import json
from html import escape as E
from pathlib import Path
from urllib.parse import quote

import audiences
import findings
import research_data as D
from bs4 import BeautifulSoup

ORIGIN = 'https://thefloridasignal.com'
LINK = '<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.300 1.300M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.300-1.300"/>'
MAIL = '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="m4 7 8 6 8-6"/>'
SEND = '<path d="M12 15V3m0 0L8 7m4-4 4 4M5 12v8h14v-8"/>'
SAVE = '<path d="M12 3v12m0 0 4-4m-4 4-4-4M5 20h14"/>'
COPY = f'<button type="button" data-net="copy" hidden><svg viewBox="0 0 24 24" aria-hidden="true">{LINK}</svg><span>Copy link</span></button>'
# Names on the heat map, so a reader can find their way.
LANDMARKS = (('Downtown Fort Lauderdale', 'Downtown'), ('Coral Ridge', 'Coral Ridge'), ('Central Beach Alliance', 'Central Beach'), ('Lauderdale Manors', 'Lauderdale Manors'))
SOURCE = 'City of Fort Lauderdale permit records'
# address: the live view behind it, and its place in the menu of graphics
GRAPHICS = {
    'permits-by-type': '/research/#today',
    'new-construction': '/research/#neighborhoods',
    'activity-map': '/research/?heat=on#data-room-live-map',
}


def icon(paths):
    return f'<svg viewBox="0 0 24 24" aria-hidden="true">{paths}</svg>'


def frag(markup):
    return BeautifulSoup(markup, 'html.parser')


def row(path, title, kind, extra='', source='', heading='', copy=True):
    """Plain links, so sharing works before any script does. share.js adds the phone's own share sheet and Copy link."""
    # The campaign tag says a visit came from a shared link. It never identifies who shared it.
    page, _, spot = path.partition('#')
    to = lambda net: quote(f'{ORIGIN}{page}{"&" if "?" in page else "?"}utm_source={net}&utm_medium=share&utm_campaign={kind}{"#" + spot if spot else ""}', safe='')
    words = quote(title, safe='')
    out = [('x', 'X', f'https://x.com/intent/post?text={words}&url={to("x")}', 'X'), ('facebook', 'Facebook', f'https://www.facebook.com/sharer/sharer.php?u={to("facebook")}', 'f'),
           ('linkedin', 'LinkedIn', f'https://www.linkedin.com/sharing/share-offsite/?url={to("linkedin")}', 'in')]
    nets = ''.join(f'<a class="share-{k}" data-net="{k}" href="{E(url, quote=True)}" target="_blank" rel="noopener noreferrer" aria-label="Share on {name}"><b aria-hidden="true">{mark}</b></a>' for k, name, url, mark in out)
    mail = f'mailto:?subject={words}&body={words}%0A%0A{to("email")}'
    return (f'<div class="share" data-share="{kind}" data-url="{E(ORIGIN + path, quote=True)}" data-title="{E(title, quote=True)}"{f' data-from="{source}" data-heading="{heading}"' if source else ''} role="group" aria-label="Share">'
            f'<span class="share-name">Share</span><button type="button" data-net="native" hidden>{icon(SEND)}Share</button>{nets}'
            f'<a class="share-email" data-net="email" href="{E(mail, quote=True)}" aria-label="Share by email">{icon(MAIL)}</a>'
            f'{COPY if copy else ""}{extra}<span class="share-said" role="status"></span></div>')


def views(doc):
    """Share rows for the Intelligence page. Each one passes on what the reader has on screen, and its Copy link already exists."""
    for spot, path, title, source, heading in (('.ra-rank .ra-actions', '/research/#neighborhoods', 'Where new construction is being proposed', '#ra-copy', '#ra-question'),
                                               ('.ra-visit', '/research/#parcel', 'Look up a Broward property', '#ra-link', '#ra-place')):
        at = doc.select_one(spot)
        if at:
            at.insert_after(frag(row(path, title, 'view', source=source, heading=heading, copy=False)))


def script(doc, version):
    if doc.select_one('.share') and not doc.select_one('script[src*="/share.js"]'):
        doc.head.append(frag(f'<script src="/assets/site-20261129/share.js?v={version}" defer></script>'))


def facts(root):
    """What each graphic says, from the daily file. A graphic with incomplete records is left out."""
    root = Path(root)
    data = json.loads((root / D.FILE).read_text())
    found = findings.index(json.loads((root / findings.FILE).read_text()))
    week, lead = found['filings.7'], found['applications.build.90']
    start, end = D.window(data, 7)
    span = D.dates(start, end)
    out = {}
    import front_sections
    kinds = [(k, D.tally(data, k, start, end)['applications']) for k in front_sections.WEEK if audiences.whole(data, (k,), start, end)]
    if week['usable'] and len(kinds) > 2:
        out['permits-by-type'] = dict(
            title='One week of building applications in Fort Lauderdale', dates=span, bars=[[findings.WORK[k][0], n] for k, n in kinds], note='Applications, not approvals.',
            text=f'Building permit applications for {findings.word(len(kinds))} types of work, each counted once. They are applications, not approvals. The city’s system also holds revisions and contractor paperwork: {week["filings"]:,} filings in all.', alt='Bars for ' + ', '.join(f'{findings.WORK[k][0].lower()} {n}' for k, n in kinds) + '.', name='Permits by type of work')
    if lead['usable'] and lead['leaders']:
        when = D.dates(*D.window(data, 90))
        most = lead['leaders'][0] if len(lead['leaders']) == 1 else 'Several neighborhoods'
        out['new-construction'] = dict(
            title=f'{most} leads Fort Lauderdale in new construction applications' if len(lead['leaders']) == 1 else 'Where new construction is being proposed in Fort Lauderdale',
            dates=when, svg='/assets/site-20261129/snapshots/neighborhoods.svg', places=[[r['name'], D.short(r['name']), r['addresses']] for r in lead['ranking'][:3]],
            note='Addresses with new construction applications.', text=f'{lead["headline"]} An application isn’t a permit or finished work.',
            alt='A map of Fort Lauderdale neighborhoods, shaded by addresses with new construction applications.' + (f' {most} is outlined in gold.' if len(lead['leaders']) == 1 else ''), name='New construction by neighborhood')
    if week['usable'] and week['located']:
        out['activity-map'] = dict(
            title=f'Where {week["located"]:,} Fort Lauderdale permit filings clustered', dates=span, svg='/assets/site-20261129/snapshots/heat.svg', places=[[full, near, None] for full, near in LANDMARKS], note='Warmer colors mean more filings close together.',
            text=f'{week["headline"]} Warmer colors mean more filings close together, not more value or risk.', alt='A heat map of a week of permit filings across Fort Lauderdale.', name='Activity map')
    return out


def picture(slug, fact):
    """share_cards.py puts the finished picture here."""
    return f'<img alt="{E(fact["title"] + ". " + fact["alt"], quote=True)}" data-card="{slug}" decoding="async" height="630" src="/assets/site-20261129/share/index-1200x630.png" width="1200"/>'


def page(doc, slug, root):
    """One graphic: the picture, its words, its source, and every way to pass it on."""
    fact = facts(root).get(slug)
    main = doc.main
    main.clear()
    if not fact:
        main.append(frag('<section class="wrap page-top"><h1>This graphic is being updated</h1><p class="dek">Some of the city’s records haven’t arrived yet. It returns when they do.</p><div class="actions"><a class="btn" href="/graphics/">See the other graphics</a></div></section>'))
        return
    save = f'<a class="share-save" data-net="download" data-card-link="{slug}" download="florida-signal-{slug}.jpg" href="/assets/site-20261129/share/index-1200x630.png">{icon(SAVE)}Download</a>'
    doc.title.string = fact['title'] + ' | Florida Signal'
    for meta in doc.select('meta[name=description],meta[property="og:description"],meta[name="twitter:description"]'):
        meta['content'] = fact['text']
    main.append(frag(f'''<section class="wrap page-top"><a class="in-back" href="/graphics/">All graphics</a><h1>{E(fact["title"])}</h1><p class="dek">{E(fact["dates"])}</p></section>
<section class="wrap graphic-one"><figure>{picture(slug, fact)}</figure>{row(f"/graphics/{slug}/", fact["title"], "graphic", save)}
<div class="graphic-say"><p>{E(fact["text"])}</p><p class="fine">Source: {SOURCE}, counted by Florida Signal. Updated every morning. You’re welcome to post this picture with a link to this page.</p><p class="actions"><a class="btn" href="{E(GRAPHICS[slug], quote=True)}">Explore it live</a></p></div></section>'''))


def index(doc, root):
    made = facts(root)
    cards = ''.join(f'<li><a href="/graphics/{slug}/">{picture(slug, f)}<b>{E(f["name"])}</b></a><p>{E(f["dates"])}</p>{row(f"/graphics/{slug}/", f["title"], "graphic")}</li>' for slug, f in made.items())
    doc.main.select_one('[data-graphics]').replace_with(frag(f'<ul class="graphic-list">{cards}</ul>'))


def jobs(root):
    """The pictures share_cards.py draws, one for each graphic."""
    made = facts(root)
    return {'graphic-' + slug: dict(art='graphic', label=made[slug]['dates'], title=made[slug]['title'], bars=made[slug].get('bars'), map=made[slug].get('svg', ''), places=made[slug].get('places', []), note=made[slug]['note'],
                                    topic='Source: ' + SOURCE, alt=made[slug]['title'] + '. ' + made[slug]['alt'])
            if slug in made else dict(art='skyline', label='Graphics', title='Fort Lauderdale development, in one picture', alt='Fort Lauderdale skyline and waterways.') for slug in GRAPHICS}


def place(root, slug, src):
    """Swap the finished picture into every page that shows it."""
    for file in [root / 'graphics/index.html', root / f'graphics/{slug}/index.html']:
        if not file.is_file():
            continue
        raw = file.read_text()
        doc = BeautifulSoup(raw, 'html.parser')
        for img in doc.select(f'img[data-card="{slug}"]'):
            img['src'] = src
        for a in doc.select(f'a[data-card-link="{slug}"]'):
            a['href'] = src
        file.write_text(str(doc), encoding='utf-8')
