"""Check the actual, crawlable reader without loading application JavaScript."""
from pathlib import Path
from urllib.parse import urlsplit
import json, re, sys, hashlib
from bs4 import BeautifulSoup

BASE='https://thefloridasignal.com'
def check(root):
    scope=BeautifulSoup((root/'assets/site-20261129/analytics-scope.html').read_text(),'html.parser')
    assert scope.find('meta',attrs={'name':'referrer'})['content']=='no-referrer'
    assert 'noindex' in scope.find('meta',attrs={'name':'robots'})['content']
    assert not scope.select('form, a, script, iframe')
    images=set()
    counts=0
    articles={a['canonical_path']:a for a in json.loads((root/'publication.json').read_bytes())['articles']}
    pages=list(root.rglob('index.html'))+list((root/'fort-lauderdale/share').glob('*.html'))
    for file in pages:
        rel=file.relative_to(root).as_posix()
        if rel.startswith(('my-signal/','members/')): continue
        soup=BeautifulSoup(file.read_text(),'html.parser')
        def one(selector):
            nodes=soup.select(selector)
            assert len(nodes)==1,(rel,selector,len(nodes))
            return nodes[0]
        def meta(key):
            attr='property' if key.startswith(('og:', 'article:')) else 'name'
            val=one(f'meta[{attr}="{key}"]')['content']
            assert val.strip(),(rel,key)
            return val
        url=one('link[rel="canonical"]')['href']
        assert url==meta('og:url') and url.startswith(BASE+'/'),rel
        assert meta('og:title')==meta('twitter:title')
        assert meta('description')==meta('og:description')==meta('twitter:description')
        assert meta('twitter:card')=='summary_large_image'
        assert meta('twitter:image:alt')==meta('og:image:alt')
        image=meta('og:image')
        assert image==meta('twitter:image')==meta('og:image:secure_url')
        assert image.startswith(BASE+'/assets/site-20261129/share/edition/')
        data=(root/urlsplit(image).path.lstrip('/')).read_bytes()
        assert image.endswith(hashlib.sha256(data).hexdigest()[:16]+'.jpg')
        assert meta('og:image:type')=='image/jpeg' and data.startswith(b'\xff\xd8')
        assert len(data)<1000000
        frame=re.search(rb'\xff[\xc0-\xc3]..\x08(..)(..)',data,re.DOTALL)
        assert frame and [int.from_bytes(s,'big') for s in frame.groups()]==[630,1200]
        assert meta('og:image:width')=='1200' and meta('og:image:height')=='630'
        path='/'+rel.removesuffix('index.html')
        if path in articles:
            a=articles[path]
            assert meta('og:type')=='article' and meta('og:title')==(a.get('social_headline') or a['headline'])
            assert meta('og:description')==a['dek']
            assert meta('article:published_time')==a['published_at']
            assert meta('article:modified_time')==a['modified_at']
        if url==BASE+path:
            assert image not in images
            images.add(image)
            assert 'noindex' not in meta('robots')
            one('script[src*="/analytics.js"]')
            assert not soup.select('script[src*="googletagmanager.com"]')
            schemas=[json.loads(s.string) for s in soup.select('script[type="application/ld+json"]')]
            assert schemas,(rel,'missing schema')
        assert not soup.select('[href="/BRAND_KIT.md"]')
        counts+=1
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'publication-client'))
    from share_cards import PAGES
    assert len(images)==len(articles)+len(PAGES),(len(images),len(articles),len(PAGES))
    print('Share metadata checked on',counts,'pages including',len(articles),'signed stories.',len(images),'canonical cards.')
if __name__=='__main__':
    check(Path(sys.argv[1]))
