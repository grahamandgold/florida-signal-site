"""Check the actual Pages build before release; this script never deploys."""
from pathlib import Path
import hashlib
import sys

ROOT = Path(__file__).resolve().parents[1]

def check(destination):
    artifact = Path(destination).resolve()
    if not artifact.is_dir() or artifact == ROOT:
        raise ValueError('Choose the generated Pages artifact directory')
    excludes = [line[4:].strip() for line in (ROOT / '_config.yml').read_text().splitlines()
                if line.startswith('  - ')]
    for name in excludes:
        if (artifact / name).exists():
            raise AssertionError('Excluded source appeared in Pages output: ' + name)
    for name in ['index.html', '404.html', 'news/index.html', 'rss.xml', 'sitemap.xml', 'article-sitemap.xml', 'news-sitemap.xml']:
        if not (artifact / name).is_file():
            raise AssertionError('Reader artifact is missing: ' + name)
    articles = list((ROOT / 'news').glob('fsa_*/index.html'))
    assert articles
    assert {p.relative_to(ROOT) for p in articles} == {p.relative_to(artifact) for p in (artifact / 'news').glob('fsa_*/index.html')}
    for source in articles:
        built = artifact / source.relative_to(ROOT)
        if not built.is_file() or built.read_bytes() != source.read_bytes():
            raise AssertionError('Approved article changed in Pages build: ' + source.parent.name)
    logo = Path('brand/florida-signal-logo-avatar-kit-2026-08-16/production-hires-v2/fs-lockup-compact-navy-2510.png')
    assert hashlib.sha256((artifact / logo).read_bytes()).digest() == hashlib.sha256((ROOT / logo).read_bytes()).digest()
    assert 'That page isn’t here.' in (artifact / '404.html').read_text()
    print(f'Pages artifact passed: {len(excludes)} exclusions, {len(articles)} exact articles, reader feeds, 404 and existing email logo.')

if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python3 tests/check_pages_artifact.py GENERATED_DIRECTORY')
    check(sys.argv[1])
