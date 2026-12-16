"""Reversible public entrance. All reader files remain public, including /preview/."""
import json
from pathlib import Path
from bs4 import BeautifulSoup

MODE = json.loads(Path(__file__).with_name('homepage.json').read_text())['comingSoon']
if type(MODE) is not bool:
    raise ValueError('comingSoon must be true or false')
READER = 'preview' if MODE else ''


def install(root, brand):
    if not MODE:
        return
    root = Path(root)
    home = root / 'index.html'
    preview = root / READER
    preview.mkdir()
    doc = BeautifulSoup(home.read_text(), 'html.parser')
    for tag in doc.select('meta[name=robots],meta[name=googlebot],meta[name=referrer]'):
        tag.decompose()
    doc.head.append(doc.new_tag('meta', attrs={'name':'robots', 'content':'noindex,nofollow'}))
    doc.head.append(doc.new_tag('meta', attrs={'name':'referrer', 'content':'no-referrer'}))
    doc.body['data-reader-preview'] = ''
    (preview / 'index.html').write_text(str(doc))
    cover = Path(__file__).with_name('coming-soon.html').read_text()
    home.write_text(cover.replace('<!--brand-->', brand))

    # Keep the old newsletter shortcut useful without exposing the preview.
    alias = root / 'newsletter/index.html'
    if alias.is_file():
        redirect = alias.read_text().replace('url=/"','url=/newsletters/"')
        redirect = redirect.replace('replace("/")','replace("/newsletters/")')
        alias.write_text(redirect.replace('href="/"','href="/newsletters/"'))


def verify(root):
    root = Path(root)
    home = BeautifulSoup((root/'index.html').read_text(), 'html.parser')
    if bool(home.select_one('body[data-coming-soon]')) != MODE:
        raise ValueError('Unexpected homepage mode')
    if not MODE:
        if (root/'preview').exists():
            raise ValueError('Retire the preview when reopening the homepage')
        return
    if home.select_one('form, iframe, nav, article, [href*="/preview/"]') or not home.select_one('h1') or home.h1.get_text(strip=True) != 'Coming soon.':
        raise ValueError('The front page must show the launch notice without reader navigation')
    for asset in home.select('img[src],script[src],link[rel=stylesheet],link[rel=icon],link[rel=preload]'):
        if not (root / (asset.get('src') or asset['href']).split('?')[0].lstrip('/')).is_file():
            raise ValueError('Missing launch page asset')
    doc = BeautifulSoup((root/READER/'index.html').read_text(), 'html.parser')
    if not doc.select_one('body[data-reader-preview]') or not doc.select_one('meta[name=robots][content="noindex,nofollow"]'):
        raise ValueError('The reader preview must be marked noindex')
    for file in [*root.glob('*sitemap*.xml'), root/'rss.xml']:
        if file.exists() and '/preview/' in file.read_text():
            raise ValueError('A public feed advertises the preview')
