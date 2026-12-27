"""Keeps the homepage short on a phone. Secondary parts wait behind a button; the wider layouts show everything as before."""
from bs4 import BeautifulSoup

# What to fold, and what its button says. Headlines and findings always stay in view.
FOLDS = (('.explore.permits .week-map', 'week', 'Show this week’s map'),
         ('#market .bars', 'bars', 'See the chart'),
         ('#next-market .next-choices', 'next', 'Pick a market'),
         ('#site-brief .trail', 'trail', 'See one property’s filings'),
         ('#site-brief .brief-facts', 'brief', 'What you get'))
# Already offered a few inches away on a phone.
WIDE = ('.tool-cards', '#market .near-card', '#site-brief .brief-pic', '#more .meeting-list-item:nth-of-type(n+4)')


def install(home):
    for selector, name, label in FOLDS:
        body = home.select_one(selector)
        if not body:
            continue
        key = body.get('id') or 'fold-' + name
        body['id'] = key
        body['class'] = [*body.get('class', []), 'fold-body']
        body.insert_before(BeautifulSoup(f'<button type="button" class="fold" aria-expanded="false" aria-controls="{key}">{label}</button>', 'html.parser'))
    for selector in WIDE:
        for node in home.select(selector):
            node['class'] = [*node.get('class', []), 'wide-only']
    home.head.append(BeautifulSoup('<noscript><style>.fold{display:none!important}.fold-body{display:block!important}</style></noscript>', 'html.parser'))
