"""Invitations and sponsor placements. The words live in calls.json, so changing one never touches a layout."""
import json
from datetime import date
from html import escape as E
from pathlib import Path

CALLS = json.loads(Path(__file__).with_name('calls.json').read_text())
JOIN = '/my-signal/#join'
SLOTS = ('week', 'maps', 'newsletter')


def checked(rows):
    """A sponsor needs a known place, a secure address and real dates. Anything else stops the build."""
    for s in rows:
        if s.get('slot') not in SLOTS or not s.get('name') or not str(s.get('url', '')).startswith('https://') or date.fromisoformat(s['from']) > date.fromisoformat(s['through']):
            raise ValueError('Fix this sponsor in calls.json: ' + str(s.get('name')))
    if len({(s['slot'], s['from']) for s in rows}) != len(rows):
        raise ValueError('Two sponsors share a place and a start date')
    return rows


def sponsor(slot, today, rows=None):
    row = next((s for s in checked(CALLS['sponsors'] if rows is None else rows) if s['slot'] == slot and s['from'] <= today.isoformat() <= s['through']), None)
    if not row:
        return ''
    line = f' <span>{E(row["line"])}</span>' if row.get('line') else ''
    return f'<p class="sponsor" data-until="{E(row["through"])}" data-sponsor="{slot}"><b>Sponsored</b> <a href="{E(row["url"], quote=True)}" rel="sponsored noopener" target="_blank">{E(row["name"])}</a>{line}</p>'


def button(text, members, place, style='btn'):
    """My Signal while it's open. The newsletter signup until then."""
    if members:
        return f'<a class="{style}" data-call="{place}" href="{JOIN}">{E(text)}</a>'
    return f'<button class="{style}" data-call="{place}" data-signup="The Broward Lede" type="button">{E(text)}</button>'


def header(members):
    # A link either way, so it works before any script does.
    return f'<a class="ed-sub" data-call="header" href="{JOIN if members else "/newsletters/#lede"}">{E(CALLS["header"]["join" if members else "letter"])}</a>'


def top(members):
    """Right under the lead stories."""
    words = CALLS['top']['join' if members else 'letter']
    if members:
        action = f'<div class="call-acts">{button(words["button"], True, "top")}<button class="linklike" data-call="top-letter" data-signup="The Broward Lede" type="button">Or just get the weekly newsletter</button></div>'
    else:
        action = (f'<form class="lede-form" data-lede-form=""><label for="lede-top">Email address</label><div class="field-row"><input autocomplete="email" id="lede-top" inputmode="email" name="email" placeholder="you@example.com" required type="email"/>'
                  f'<button class="btn" data-call="top" type="submit">{E(words["button"])}</button></div><p class="fine">{E(words["fine"])} <a href="/privacy/">Privacy</a></p></form>')
    return f'<section class="call navy" id="join" aria-labelledby="join-title"><div class="wrap"><div><h2 id="join-title">{E(words["title"])}</h2><p class="dek">{E(words["text"])}</p></div>{action}</div></section>'


def line(place, members):
    return f'<p class="call-line">{button(CALLS[place]["join" if members else "letter"], members, place, "linklike")}</p>'


def partner():
    p = CALLS['partner']
    return f'<section class="partner navy" id="partner" aria-labelledby="partner-title"><div class="wrap"><div><p class="brief-name">{E(p["name"])}</p><h2 id="partner-title">{E(p["title"])}</h2><p class="dek">{E(p["text"])}</p></div><a class="btn ghost" data-call="partner" href="/advertise/">{E(p["button"])}</a></div></section>'


def install(home, members, today):
    """Fill the homepage's marked places."""
    from bs4 import BeautifulSoup
    frag = lambda s: BeautifulSoup(s, 'html.parser')
    for name, made in (('top', lambda: top(members)), ('partner', partner)):
        slot = home.select_one(f'[data-call-{name}]')
        if slot:
            slot.replace_with(frag(made()))
    for place, selector in (('week', '.changed .changed-grid'), ('maps', '#maps .tool-cards')):
        spot = home.select_one(selector)
        if spot:
            spot.insert_after(frag(sponsor(place, today) + line(place, members)))
    band = home.select_one('#newsletters .dek')
    paid = sponsor('newsletter', today)
    if band and paid:
        band.insert_after(frag(paid))
