"""Verify the generated reader artifact against its signed public projection."""
import json,sys
from pathlib import Path
from bs4 import BeautifulSoup
from client import key
import markets, story_visuals, homepage
from signed_feed import verify_envelope
from wire_adapter import validate_live_article

def verify(root):
 root=Path(root);state=json.loads((root/'publication-state.json').read_text());envelope=state['signed_publication']
 # Freshness is separately checked at promotion. This verifies bytes and schema.
 data=verify_envelope(envelope,key(Path(__file__).with_name('public-key.txt')),now=envelope['payload']['issued_at'])
 ids={a['article_id'] for a in data['articles']}
 if ids!={p.parent.name for p in (root/'news').glob('fsa_*/index.html')}:raise ValueError('Unexpected or missing public article')
 homepage.verify(root)
 coverage=markets.load()
 images={}
 areas={}
 regional=[]
 for a in data['articles']:
  p=root/a['canonical_path'].strip('/')/'index.html';doc=BeautifulSoup(p.read_text(),'html.parser');article=doc.select_one('article[data-article-id]')
  image=article.select_one('figure.article-photo img,figure.story-place img')
  if not image or not image.get('alt','').strip():
   raise ValueError('Provide a credited photo or reviewed location view for '+a['article_id'])
  src=image.get('src','')
  if src.startswith(story_visuals.ROOT):
   view=story_visuals.aerial(a,coverage,root)
   if not view or view['src']!=src or not article.select_one('figure.story-place figcaption a'):
    raise ValueError('Unverified location image')
   if view['context']:
    regional.append(a['article_id'])
   slug=view['area']
   link=article.select_one('a.view-nearby')
   if slug:
    if not link or link['href']!='/nearby/#view-'+slug:
     raise ValueError('Story does not open its reviewed area')
    place=story_visuals.VIEWS[slug]
    areas[slug]=dict(name=place['area'],url=a['canonical_path'],lat=place['lat'],lon=place['lon'])
   elif link:
    raise ValueError('Unexpected area link on contextual image')
  elif src not in [m['source_url'].removeprefix('https://thefloridasignal.com') for m in a['media'] if m['role']=='photo']:
   raise ValueError('Unbound story photo')
  images[a['canonical_path']]=src
  observation={'status':200,'url':'https://thefloridasignal.com'+a['canonical_path'],'canonical':doc.select_one('link[rel=canonical]')['href'],
   'redirects':False,'login_form':bool(doc.select_one('form input[type=password]')),'indexable':not any('noindex' in n.get('content','') for n in doc.select('meta[name=robots]')),
   **{k:article.get('data-'+k.replace('_','-')) for k in ('article_id','revision_id','content_hash','public_context_hash')},
   'headline':article.h1.get_text(),'real_article_body':bool(article.select('p:not(.meta):not(.eyebrow):not(.dek)'))}
  if not validate_live_article(a,observation):raise ValueError('Rendered article binding failed')
 for folder,selector,link in [('news','.story-list article','h3 a'),('','.ed-lead,.ed-row','a')]:
  listing=BeautifulSoup((root/(folder or homepage.READER)/'index.html').read_text(),'html.parser')
  if listing.select_one('.ed-credit-row,.in-credit,.ip-panel img'):
   raise ValueError('Unexpected listing credit or preview image on /'+folder)
  if not folder and len(listing.select('.ed-lead'))!=int(bool(ids)):
   raise ValueError('Expected exactly one homepage lead when reporting is available')
  for card in listing.select(selector):
   href=card.select_one(link)['href']
   if href not in images:
    raise ValueError('Unapproved story link on /'+folder)
   if not folder and 'ed-lead' in card.get('class',[]):
    photos=card.select('img')
    if len(photos)!=1 or photos[0].get('src')!=images[href]:
     raise ValueError('Homepage lead photo does not match the article')
   elif card.select_one('img,picture,figure'):
    raise ValueError('Secondary headlines must be text only on /'+folder)
 # The shortcuts are generated after the static Pages build. Verify the final
 # artifact too, including the local-only path and signed article destinations.
 nearby=BeautifulSoup((root/'nearby/index.html').read_text(),'html.parser')
 if not nearby.select_one('script[data-local-only]') or not nearby.select_one('meta[name=referrer][content=no-referrer]'):
  raise ValueError('Nearby privacy controls missing')
 if json.loads(nearby.select_one('#nb-reporting').get('data-views','{}'))!=areas:
  raise ValueError('Nearby must match the approved story areas')
 print(len(areas),'story areas linked. Regional fallback requiring an image review:',', '.join(regional) or 'none')
 approved={a['canonical_path'] for a in data['articles']}
 if any(a.get('href') not in approved for a in nearby.select('#nb-reporting a')):
  raise ValueError('Unexpected article in Nearby')
 for page,selector in [('','.ed-tasks'),('research','.ra-top'),('search','main'),('map','main'),('fort-lauderdale/neighborhoods','main')]:
  doc=BeautifulSoup((root/(page or homepage.READER)/'index.html').read_text(),'html.parser')
  if not all(doc.select_one(part+' a[href="/nearby/"]') for part in [selector,'.ed-pages','#ed-menu']):
   raise ValueError('Missing Nearby navigation on /'+page)
 for folder in ['members','member-ops','member-tests','publication-client','supabase','cms','ops','tests']:
  if (root/folder).exists():raise ValueError('Private/source material in reader artifact')
 print('Verified',len(ids),'approved reader articles, canonical identities and source exclusions')
if __name__=='__main__':verify(sys.argv[1])
