"""Asks readers where Florida Signal should go next. One list, used by the question on the page and by the signup.

A vote sends the market's name to the site's own counter and nothing about the reader. A signup carries the same name in its source field.
"""
from bs4 import BeautifulSoup

MARKETS = (('palm-beach', 'Palm Beach'), ('miami-dade', 'Miami-Dade'), ('southwest-florida', 'Southwest Florida'),
           ('tampa-bay', 'Tampa Bay'), ('orlando', 'Orlando'), ('jacksonville', 'Jacksonville'))


def frag(text):
    return BeautifulSoup(text, 'html.parser')


def choices():
    buttons = ''.join(f'<button type="button" value="{slug}" aria-pressed="false">{name}</button>' for slug, name in MARKETS)
    return f'<div data-next-market=""><div class="next-choices" role="group" aria-labelledby="next-market-title">{buttons}</div><p class="next-said" role="status"></p></div>'


def question():
    return f'''<section class="band wash next-market" id="next-market" aria-labelledby="next-market-title"><div class="wrap split top"><div><h2 id="next-market-title">Where should we go next?</h2><p class="dek">We cover Broward County today. Pick the market you’d want after that.</p></div>
{choices()}</div></section>'''


def install(doc, home):
    """The homepage has its own place for the question. The newsletter page gets it under the last section. The signup asks too, and it's optional."""
    step = doc.select_one('#signup-form #zip-step details')
    if step and not doc.select_one('#signup-next'):
        options = ''.join(f'<option value="{slug}">{name}</option>' for slug, name in MARKETS)
        step.insert_before(frag(f'<label for="signup-next">Where should we go next? (optional)</label><select id="signup-next" name="next_market"><option value="">Choose a market</option>{options}</select>'))
    place = doc.select_one('#next-market')
    if place and not place.select_one('[data-next-market]'):
        place.select_one('.dek').insert_after(frag(choices()))
    if home and not place:
        home.insert_after(frag(question()))
