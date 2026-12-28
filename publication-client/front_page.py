"""Fill the homepage, Development page and story status notes from the signed feed.

The page layout lives in index.html and development/index.html. This file only places
approved stories into it, so a new story, correction or withdrawal never needs a design change.
"""
import json
import re
from datetime import date, datetime, timedelta, timezone
from html import escape as E
from pathlib import Path
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup

import front_sections
import markets
from meeting_snapshot import MONTHS

ZONE = ZoneInfo('America/New_York')
PASSED = {k: v for k, v in json.loads(Path(__file__).with_name('story_status.json').read_text()).items() if k != 'about'}

# Stage names a reader sees. A story shows the stage signed with it, or the checked decision recorded for that exact revision.
STAGES = {
    'proposal': 'Proposed', 'pre-application': 'Proposed', 'filed': 'Application filed', 'under-review': 'Under review',
    'scheduled-vote': 'Scheduled for consideration', 'approved': 'Approved', 'denied': 'Denied', 'deferred': 'Deferred',
    'issued': 'Permit issued', 'permit-issued': 'Permit issued', 'under-construction': 'Under construction', 'completed': 'Completed',
}
PIPELINE = ['Proposed', 'Application filed', 'Under review', 'Scheduled for consideration', 'Approved', 'Denied', 'Deferred', 'Permit issued', 'Under construction', 'Completed']
DEVELOPMENT = {'development-permits', 'construction-permits', 'planning-requests', 'zoning-land-use', 'live-local-act', 'affordable-housing'}


def fragment(s):
    return BeautifulSoup(s, 'html.parser')


def ap(day):
    return f'{MONTHS[day.month - 1]} {day.day}'


def published(article):
    return datetime.fromisoformat(article['published_at'].replace('Z', '+00:00')).astimezone(ZONE)


def name(article):
    return article.get('display_headline') or article['headline']


def stage(article):
    settled = front_sections.result(article)
    if settled:
        return settled['result']
    return STAGES.get(article.get('stage_label', '').replace('_', '-'))


def note(article, today):
    """What the desk still has to follow up. It ranks older votes lower and stays off the page."""
    if front_sections.decision(article):
        return ''
    known = PASSED.get(article['article_id'])
    if isinstance(known, dict):
        return known['note'] if date.fromisoformat(known['date']) < today else ''
    if known:
        vote = date.fromisoformat(known)
        return '' if vote >= today else f'A vote was set for {ap(vote)}. We haven’t reported the outcome.'
    if stage(article) == 'Scheduled for consideration' and today - published(article).date() > timedelta(days=10):
        return 'A vote was scheduled when this story ran. We haven’t reported the outcome.'
    return ''


def order(articles, today, featured=None):
    """The editor's pick, then newest first. A story whose vote or event has passed gives up three weeks."""
    def rank(a):
        settled = PASSED.get(a['article_id'])
        penalty = 28 if isinstance(settled, dict) and note(a, today) else 21 if note(a, today) else 0
        return published(a).date() - timedelta(days=penalty), a['modified_at']
    ranked = sorted(articles, key=rank, reverse=True)
    return sorted(ranked, key=lambda a: a['article_id'] != featured)


class Cards:
    def __init__(self, coverage, places, photos, today):
        self.coverage, self.places, self.photos, self.today = coverage, places, photos, today

    def meta(self, a):
        when = published(a)
        topic = (a.get('topic_display') or {}).get('label') or ''
        # The street is enough on a card. The story page names the city.
        place = re.sub(r'(?<=\S), Fort Lauderdale$', '', markets.place_label(a, self.coverage) or '')
        day = f'<time datetime="{E(a["published_at"], quote=True)}">{ap(when)}, {when.year}</time>'
        return ('<p class="meta">' + ''.join(f'<span class="{c}">{E(t)}</span>' for c, t in (('topic', topic), ('place', place)) if t) + day + '</p>')

    def title(self, a):
        return E(name(a))

    def picture(self, a):
        """The same reviewed picture the story page uses: source, alt text and lighter copies."""
        view = self.photos.get(a['article_id'])
        if view:
            return view[0], view[1], ''
        place = self.places[a['article_id']]
        return place['src'], place['alt'], place['sizes']

    def lead(self, a):
        k = a['article_id']
        view = self.photos.get(k)
        walk = sizes = ''
        if view:
            src, alt, credit = view
        else:
            place = self.places.get(k)
            src, alt, credit = place['src'], place['alt'], ('Regional view. ' if place['context'] else '') + place['credit']
            sizes = place['sizes']
            if place.get('street'):
                s = place['street']
                walk = f' data-street="{s["url"]}" data-street-title="{s["title"]}" data-street-auto=""' + (f' data-street-photo="{s["photo"]}"' if s['photo'] else '')
                walk += f' data-street-credit="Google Street View, {s["captured"]}"'
        node = fragment(f'''<article class="ed-lead" data-revision-id="{a['revision_id']}"><div class="street"{walk}><a href="{E(a['canonical_path'], quote=True)}" tabindex="-1"><img alt="{alt}" fetchpriority="high" height="660" src="{src}"{sizes} width="1200"/></a></div>
<a href="{E(a['canonical_path'], quote=True)}"><h2>{self.title(a)}</h2></a>
<p class="dek">{E(a.get('dek') or '')}</p>{self.meta(a)}<p class="credit">{credit}</p></article>''').article
        markets.tag(node, markets.location(a, self.coverage))
        return node

    def row(self, a, dek=False, front=False):
        settled = front_sections.result(a) if front else None
        node = fragment(f'''<article class="ed-row" data-revision-id="{a['revision_id']}"><h3><a href="{E(a['canonical_path'], quote=True)}">{self.title(a)}</a></h3>
{'<p>' + E(a.get('dek') or '') + '</p>' if dek else ''}{self.meta(a)}{'<p class="stamp">' + E(front_sections.tag(settled)) + '</p>' if settled else ''}</article>''').article
        markets.tag(node, markets.location(a, self.coverage))
        return node


def home(doc, articles, cards, featured=None):
    live = {a['article_id']: a for a in articles}
    slot = doc.select_one('[data-approved-home-news]')
    slot.clear()
    ranked = order(articles, cards.today, featured)
    if ranked:
        slot['class'] = 'front-grid'
        slot.append(cards.lead(ranked[0]))
        # Decisions with their own pictures further down the page aren't repeated beside the lead.
        shown = front_sections.featured(ranked[1:], cards.today)
        below = {a['article_id'] for a in shown}
        side = fragment('<div class="front-list"><div class="line"><h2>Top stories</h2><a class="more-link" href="/news/">All stories</a></div></div>').div
        for a in [a for a in ranked[1:] if a['article_id'] not in below][:5]:
            side.append(cards.row(a, front=True))
        slot.append(side)
        place = doc.select_one('[data-decided]')
        if place:
            made = front_sections.decided(shown, cards, cards.today)
            place.replace_with(fragment(made)) if made else place.decompose()
    else:
        slot.append(fragment('<p>Our first stories are with an editor. <a href="/newsletters/">Get The Broward Lede</a> to see them when they run.</p>'))
    # An example tied to a story leaves with it.
    for item in doc.select('[data-needs-article]'):
        a = live.get(item['data-needs-article'])
        if a:
            item.select_one('[data-article-link]')['href'] = a['canonical_path']
        else:
            item.decompose()


def development(doc, articles, cards):
    slot = doc.select_one('[data-development]')
    groups = {}
    for a in order(articles, cards.today):
        if stage(a) and DEVELOPMENT & {t['slug'] for t in a.get('taxonomy') or []}:
            groups.setdefault(stage(a), []).append(a)
    if not groups:
        return
    slot.clear()
    for name in PIPELINE:
        if name not in groups:
            continue
        section = fragment(f'<section class="stage-group"><h2>{name}</h2><div class="stage-list"></div></section>').section
        for a in groups[name]:
            section.div.append(cards.row(a, dek=True))
        slot.append(section)


def today():
    return datetime.now(timezone.utc).astimezone(ZONE).date()
