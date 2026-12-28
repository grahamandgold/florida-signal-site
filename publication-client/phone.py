"""Keeps the homepage short on a phone. Secondary parts wait behind a button; the wider layouts show everything as before."""
from bs4 import BeautifulSoup

# What to fold, and what its button says. Headlines and findings always stay in view.
FOLDS = (('#next-market .next-choices', 'next', 'Pick a market'),)


def install(home):
    for selector, name, label in FOLDS:
        body = home.select_one(selector)
        if not body:
            continue
        key = body.get('id') or 'fold-' + name
        body['id'] = key
        body['class'] = [*body.get('class', []), 'fold-body']
        body.insert_before(BeautifulSoup(f'<button type="button" class="fold" aria-expanded="false" aria-controls="{key}">{label}</button>', 'html.parser'))
    home.head.append(BeautifulSoup('<noscript><style>.fold{display:none!important}.fold-body{display:block!important}</style></noscript>', 'html.parser'))
