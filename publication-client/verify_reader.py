"""Verify the generated reader artifact against its signed public projection."""
import json,re,sys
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
 for card in BeautifulSoup((root/'development/index.html').read_text(),'html.parser').select('.stage-list .ed-row'):
  if any(i.get('src')!=images.get(card.select_one('h3 a')['href']) for i in card.select('img')):raise ValueError('A picture on /development does not match its story')
 for folder,selector,link in [('news','.story-list article','h3 a'),('','.ed-lead,.ed-row','a')]:
  listing=BeautifulSoup((root/(folder or homepage.READER)/'index.html').read_text(),'html.parser')
  if listing.select_one('.ed-credit-row,.in-credit,.ip-panel img'):
   raise ValueError('Unexpected listing credit or preview image on /'+folder)
  if not folder and len(listing.select('.ed-lead'))!=int(bool(ids)):
   raise ValueError('Expected exactly one homepage lead when reporting is available')
  if not folder:
   for card in listing.select('.settled'):
    href=card.select_one('h3 a')['href']
    if href not in images or card.img.get('src')!=images[href]:raise ValueError('A decision on the homepage does not match its story')
   for link in listing.select('.follow a'):
    if link['href'] not in images:raise ValueError('Unapproved story among those being followed')
  for card in listing.select(selector):
   href=card.select_one(link)['href']
   if href not in images:
    raise ValueError('Unapproved story link on /'+folder)
   if not folder and 'ed-lead' in card.get('class',[]):
    photos=card.select('img')
    if len(photos)!=1 or photos[0].get('src')!=images[href]:
     raise ValueError('Homepage lead photo does not match the article')
   elif folder=='news':
    photos=card.select('img')
    if len(photos)!=1 or photos[0].get('src')!=images[href]:raise ValueError('A picture on /news does not match its story')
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
 for page in ['','search','research','fort-lauderdale/neighborhoods']:
  doc=BeautifulSoup((root/(page or homepage.READER)/'index.html').read_text(),'html.parser')
  if not doc.select_one('main a[href="/nearby/"]'):raise ValueError('Missing Nearby link on /'+page)
 verify_public_pages(root)
 for folder in ['members','member-ops','member-tests','publication-client','supabase','cms','ops','tests']:
  if (root/folder).exists():raise ValueError('Private/source material in reader artifact')
 print('Verified',len(ids),'approved reader articles, canonical identities and source exclusions')
def verify_public_pages(root):
 """Release rules every rendered page has to meet."""
 for file in root.rglob('*.html'):
  page='/'+file.relative_to(root).as_posix();text=file.read_text()
  if 'buy.stripe.com' in text or 'checkout.stripe.com' in text:raise ValueError('Checkout link on '+page)
  if 'broward_property_transfer' in text:raise ValueError('Held county records on '+page)
  scripts=re.findall(r'<script[^>]*\bsrc="([^"?]+)',text)
  if len(scripts)!=len(set(scripts)):raise ValueError('A script loads twice on '+page)
 for style in [*root.glob('*.css'),*(root/'assets/site-20261129').rglob('*.css'),*(root/'nearby').glob('*.css')]:
  if re.search(r'Newsreader|Georgia',style.read_text()):raise ValueError('Serif type in '+style.name)
 for script in [*root.glob('*.js'),*(root/'assets/site-20261129').glob('*.js'),*(root/'nearby').glob('*.js')]:
  if 'buy.stripe.com/' in script.read_text() and script.name!='analytics.js':raise ValueError('Checkout link in '+script.name)
 for name in ['fort-lauderdale/brand','templates','preview' if not homepage.MODE else 'my-signal']:
  if (root/name).exists():raise ValueError('Page is not for the public site: '+name)
 home=BeautifulSoup((root/'index.html').read_text(),'html.parser')
 if not homepage.MODE:
  for picture in home.select('.tool-cards img'):
   if not (root/picture['src'].lstrip('/')).is_file():raise ValueError('Missing research preview '+picture['src'])
  if any(not slot.get_text(strip=True) for slot in home.select('[data-snapshot]')):raise ValueError('A research preview has no dated caption')
 activity=json.loads((root/'assets/site-20261129/research-data.json').read_text())
 if len(activity['areas'])!=86 or any(type(n) is not int for row in activity['applications'] for n in row):raise ValueError('Research file carries more than counts')
 shared=json.loads((root/'findings.json').read_text());sample=json.loads((root/'assets/site-20261129/broward-sample.json').read_text())
 if shared['through']!=activity['through'] or sample.get('through')!=activity['through']:raise ValueError('Counts, findings and nearby records come from different days')
 if sample.get('sales'):raise ValueError('County deed sample must stay out of the public build')
 atlas=json.loads((root/'assets/site-20261129/atlas-20261212.json').read_text())
 if any('s' in row for row in atlas):raise ValueError('County transfer counts must stay out of the public build')

if __name__=='__main__':verify(sys.argv[1])
