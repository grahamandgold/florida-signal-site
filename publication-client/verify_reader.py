"""Verify the generated reader artifact against its signed public projection."""
import json,sys
from pathlib import Path
from bs4 import BeautifulSoup
from client import key
from signed_feed import verify_envelope
from wire_adapter import validate_live_article

def verify(root):
 root=Path(root);state=json.loads((root/'publication-state.json').read_text());envelope=state['signed_publication']
 # Freshness is separately checked at promotion. This verifies bytes and schema.
 data=verify_envelope(envelope,key(Path(__file__).with_name('public-key.txt')),now=envelope['payload']['issued_at'])
 ids={a['article_id'] for a in data['articles']}
 if ids!={p.parent.name for p in (root/'news').glob('fsa_*/index.html')}:raise ValueError('Unexpected or missing public article')
 for a in data['articles']:
  p=root/a['canonical_path'].strip('/')/'index.html';doc=BeautifulSoup(p.read_text(),'html.parser');article=doc.select_one('article[data-article-id]')
  observation={'status':200,'url':'https://thefloridasignal.com'+a['canonical_path'],'canonical':doc.select_one('link[rel=canonical]')['href'],
   'redirects':False,'login_form':bool(doc.select_one('form input[type=password]')),'indexable':not any('noindex' in n.get('content','') for n in doc.select('meta[name=robots]')),
   **{k:article.get('data-'+k.replace('_','-')) for k in ('article_id','revision_id','content_hash','public_context_hash')},
   'headline':article.h1.get_text(),'real_article_body':bool(article.select('p:not(.meta):not(.eyebrow):not(.dek)'))}
  if not validate_live_article(a,observation):raise ValueError('Rendered article binding failed')
 # The shortcuts are generated after the static Pages build. Verify the final
 # artifact too, including the local-only path and signed article destinations.
 nearby=BeautifulSoup((root/'nearby/index.html').read_text(),'html.parser')
 if not nearby.select_one('script[data-local-only]') or not nearby.select_one('meta[name=referrer][content=no-referrer]'):
  raise ValueError('Nearby privacy controls missing')
 approved={a['canonical_path'] for a in data['articles']}
 if any(a.get('href') not in approved for a in nearby.select('#nb-reporting a')):
  raise ValueError('Unexpected article in Nearby')
 for page,selector in [('','.ed-tasks'),('research','.ra-top'),('search','main'),('map','main'),('fort-lauderdale/neighborhoods','main')]:
  doc=BeautifulSoup((root/page/'index.html').read_text(),'html.parser')
  if not all(doc.select_one(part+' a[href="/nearby/"]') for part in [selector,'.ed-pages','#ed-menu']):
   raise ValueError('Missing Nearby navigation on /'+page)
 for folder in ['members','member-ops','member-tests','publication-client','supabase','cms','ops','tests']:
  if (root/folder).exists():raise ValueError('Private/source material in reader artifact')
 print('Verified',len(ids),'approved reader articles, canonical identities and source exclusions')
if __name__=='__main__':verify(sys.argv[1])
