"""Pull a signed approved-only projection; render against the current CI checkout.

No GitHub write credential, editor cookie, server secret or producer export is
accepted. Pages promotion is a separate workflow step after a fresh journal check.
"""
import argparse,base64,copy,hashlib,json,os,re,shutil,urllib.request,urllib.error
from http.client import HTTPException
from pathlib import Path
from datetime import datetime,timezone
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from signed_feed import verify_envelope
from publishing_site import build_site,media_file
from meeting_snapshot import refresh_meetings,meeting_digest,choose_snapshot
import research_data
from bs4 import BeautifulSoup

FEED='https://floridasignal.grahamandgold.com/api/publication-feed'
SITE='https://thefloridasignal.com/publication-state.json'
MEETINGS='https://api.thefloridasignal.com/api/meetings'
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
def get(url,limit=8*1024*1024):
 req=urllib.request.Request(url,headers={'User-Agent':'FloridaSignalApprovedPublishing/1.0','Cache-Control':'no-cache'})
 with urllib.request.build_opener(NoRedirect()).open(req,timeout=20) as r:
  raw=r.read(limit+1)
  if len(raw)>limit:raise ValueError('Projection too large')
  if url==MEETINGS:
   expected_length=r.headers.get('Content-Length')
   if r.status!=200 or (expected_length is not None and len(raw)!=int(expected_length)):
    raise ValueError('Incomplete meeting response')
  return raw
def fetch_meeting_snapshot(previous):
 try:
  current_meetings=decode(get(MEETINGS))
 except (HTTPException,OSError,ValueError):
  current_meetings=None
 return choose_snapshot(current_meetings,previous)
def decode(raw):return json.loads(raw)
LIVE='https://thefloridasignal.com/'
def published_research():
 """The counts file readers have now. A new one has to hold up against it."""
 return decode(get(LIVE+research_data.FILE+fresh_copy()))
def fresh_copy():
 # Readers' copies can sit in a cache for ten minutes. A new address skips it.
 return '?at='+datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')
def install_research(work,destination):
 choose_research(work,destination);target=destination/research_data.FILE
 target.write_text(json.dumps(research_data.settle(decode(target.read_bytes())),separators=(',',':'))+'\n')
def choose_research(work,destination):
 # The counts and the single records always travel as a pair: this run's, else the published ones, else the reviewed copies in the shell.
 pair={'research.json':research_data.FILE,'records.json':research_data.RECORD_FILE}
 if not all((work/name).is_file() for name in pair):
  try:
   for name,file in pair.items():(work/name).write_bytes(get(LIVE+file+fresh_copy()))
  except (HTTPException,OSError,ValueError):return
 data,single=(decode((work/name).read_bytes()) for name in pair);target=destination/research_data.FILE
 if data.get('version')!=1 or data['through']<decode(target.read_bytes())['through'] or single.get('through')!=data['through']:return
 shutil.copyfile(work/'research.json',target)
 place=destination/research_data.RECORD_FILE;checked=decode(place.read_bytes())
 # Planning entries are picked and checked by hand. They come from the site's own copy, never from the run.
 place.write_text(json.dumps({**checked,**{k:single[k] for k in ('through','timelines','permits','faa')}},separators=(',',':'))+'\n')
def research_record(destination):
 # What the site says about its data always describes the file it is publishing, so an older copy gets rebuilt instead of hidden.
 data=decode((destination/research_data.FILE).read_bytes())
 return {'built':data['built'],'collected':data['collected'],'digest':research_data.digest(data)}
def install_findings(destination,now=None):
 import findings
 now=now or datetime.now(timezone.utc)
 result=findings.build(decode((destination/research_data.FILE).read_bytes()),decode((destination/'assets/site-20261129/atlas-20261212.json').read_bytes()),now)
 (destination/findings.FILE).write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')
 return result
def key(path):return Ed25519PublicKey.from_public_bytes(base64.b64decode(Path(path).read_text().strip(),validate=True))
def current(public_key,minimum):
 e=decode(get(FEED));return e,verify_envelope(e,public_key,minimum_generation=minimum)
def identity(rows):return {a['article_id']:{k:a[k] for k in ('revision_id','content_hash','public_context_hash')} for a in rows}

class ProjectionStore:
 def __init__(self,projection):self.projection=copy.deepcopy(projection)
 def public_set(self):return copy.deepcopy(self.projection)
 def now(self):return datetime.now(timezone.utc)

def add_member_entry(doc):
 header=doc.select_one('.site-header')
 if header is None:return
 if not header.select_one('a[href="/my-signal/"]'):
  link=BeautifulSoup('<a class="header-member" aria-label="My Signal — sign in or account" href="/my-signal/"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="8" r="3.5"></circle><path d="M4 22v-3a8 8 0 0 1 16 0v3"></path></svg><span>My Signal</span></a>','html.parser').a
  toggle=header.select_one('#menu-toggle')
  if toggle:toggle.insert_before(link)
  else:header.append(link)
 if doc.head and not doc.select_one('link[href*="/member-entry.css"]'):
  doc.head.append(doc.new_tag('link',rel='stylesheet',href='/assets/site-20261129/member-entry.css?v=20261201'))

def member_page_html(home_html):
 doc=BeautifulSoup(Path(__file__).with_name('member-page.html').read_text(),'html.parser');home=BeautifulSoup(home_html,'html.parser')
 header=home.select_one('.site-header')
 if header and doc.select_one('.site-header'):
  doc.select_one('.site-header').replace_with(copy.deepcopy(header))
  for button in list(doc.select('.site-header button[data-signup]')):
   link=doc.new_tag('a',href='/newsletters/#lede',attrs={'class':button.get('class',[])})
   for child in list(button.contents):link.append(child.extract())
   button.replace_with(link)
 if doc.head and home.head:
  for link in home.head.select('link[href]'):
   if 'fonts.googleapis.com' in link['href'] or 'fonts.gstatic.com' in link['href']:doc.head.append(copy.deepcopy(link))
 add_member_entry(doc)
 for link in doc.select('.header-member'):link['aria-current']='page'
 return str(doc)

def gate_member_shell(source,destination,active):
 if destination.exists():shutil.rmtree(destination)
 shutil.copytree(source,destination)
 if active:
  directory=destination/'my-signal';directory.mkdir(exist_ok=True)
  (directory/'index.html').write_text(member_page_html((source/'index.html').read_text() if (source/'index.html').is_file() else '<html></html>'))
  assets=destination/'assets/site-20261129';assets.mkdir(parents=True,exist_ok=True)
  for name in ['member-entry.css','member.css','member.js']:shutil.copyfile(Path(__file__).with_name('member-assets')/name,assets/name)
  for page in destination.rglob('*.html'):
   doc=BeautifulSoup(page.read_text(),'html.parser');add_member_entry(doc);page.write_text(str(doc))
  return destination
 shutil.rmtree(destination/'my-signal',ignore_errors=True)
 for page in destination.rglob('*.html'):
  doc=BeautifulSoup(page.read_text(),'html.parser')
  for node in list(doc.select('[href^="/my-signal"],link[href*="/member-entry.css"],link[href*="/member.css"],script[src*="/member.js"]')):node.decompose()
  page.write_text(str(doc))
 for name in ['member-entry.css','member.css','member.js']:
  (destination/'assets/site-20261129'/name).unlink(missing_ok=True)
 return destination

def verify_member_gate(destination,active):
 if active:return
 if (destination/'my-signal').exists():raise ValueError('Inactive member page in final artifact')
 for page in destination.rglob('*.html'):
  doc=BeautifulSoup(page.read_text(),'html.parser')
  if doc.select('[href^="/my-signal"],link[href*="/member-entry.css"],link[href*="/member.css"],script[src*="/member.js"]'):raise ValueError('Inactive member entry in final artifact')
 for name in ['member-entry.css','member.css','member.js']:
  if (destination/'assets/site-20261129'/name).exists():raise ValueError('Inactive member asset in final artifact')

def main():
 p=argparse.ArgumentParser();p.add_argument('action',choices=['fetch','render','verify-promotion']);p.add_argument('--key',type=Path,required=True);p.add_argument('--work',type=Path,required=True);p.add_argument('--shell',type=Path);p.add_argument('--destination',type=Path);p.add_argument('--members-active',action='store_true');p.add_argument('--featured-article');args=p.parse_args()
 k=key(args.key);bootstrap=decode(Path(__file__).with_name('bootstrap.json').read_bytes());minimum=bootstrap['minimum_generation'];args.work.mkdir(parents=True,exist_ok=True)
 if args.action=='fetch':
  previous=None
  try:previous=decode(get(SITE))
  except urllib.error.HTTPError as e:
   if e.code!=404:raise
  if previous:
   old=previous['signed_publication'];history=verify_envelope(old,k,now=old['payload']['issued_at'],minimum_generation=minimum);minimum=max(minimum,history['generation'])
  e,projection=current(k,minimum)
  if not previous and identity(projection['articles'])!=bootstrap['articles']:raise ValueError('Initial cutover does not match the reviewed live articles')
  meetings=fetch_meeting_snapshot(previous.get('meeting_snapshot') if previous else None)
  for name in ('research.json','records.json'):(args.work/name).unlink(missing_ok=True)
  research,research_changed,note=research_data.refresh(Path(__file__).resolve().parents[1],previous.get('research') if previous else None,args.work,old=published_research)
  print('Research data:',note)
  if os.environ.get('GITHUB_STEP_SUMMARY'):
   with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as f:f.write('**Research data:** '+note+'\n')
  (args.work/'envelope.json').write_text(json.dumps(e))
  (args.work/'meetings.json').write_text(json.dumps(meetings))
  changed=not previous or projection['manifest_hash']!=previous['signed_publication']['payload']['publication']['manifest_hash'] or meeting_digest(meetings)!=previous.get('meeting_hash') or research_changed
  if os.environ.get('GITHUB_OUTPUT'):
   with open(os.environ['GITHUB_OUTPUT'],'a') as f:f.write('changed='+str(changed).lower()+'\n')
  print(json.dumps({'generation':projection['generation'],'approved_articles':len(projection['articles']),'changed':changed}))
 elif args.action=='render':
  if not args.shell or not args.destination:raise ValueError('Clean shell and destination required')
  e=decode((args.work/'envelope.json').read_bytes());projection=verify_envelope(e,k,minimum_generation=minimum)
  assets={}
  for a in projection['articles']:
   for m in a['media']:
    if m.get('role') not in {'web_feature','photo'}:continue
    name=media_file(m);existing=args.shell/'assets/editorial'/name
    raw=existing.read_bytes() if existing.is_file() and hashlib.sha256(existing.read_bytes()).hexdigest()==m['sha256'] else get(FEED+'/'+name,2*1024*1024)
    if hashlib.sha256(raw).hexdigest()!=m['sha256']:raise ValueError('Approved media bytes changed')
    target=args.work/name;target.write_bytes(raw);assets[m['sha256']]=target
  shell=gate_member_shell(args.shell,args.work/'reader-shell',args.members_active)
  result=build_site(ProjectionStore(projection),shell,args.destination,asset_files=assets,member_login_active=args.members_active,featured_article_id=args.featured_article or None)
  meetings=decode((args.work/'meetings.json').read_bytes());refresh_meetings(args.destination,meetings)
  install_research(args.work,args.destination)
  install_findings(args.destination)
  from reader_edition import apply_edition, brand
  import homepage
  apply_edition(args.destination,projection,args.featured_article)
  homepage.install(args.destination,brand())
  verify_member_gate(args.destination,args.members_active)
  state={'signed_publication':e,'meeting_hash':meeting_digest(meetings),'meeting_snapshot':meetings,'research':research_record(args.destination)}
  (args.destination/'publication-state.json').write_text(json.dumps(state,separators=(',',':')))
  print(json.dumps({k:result[k] for k in ('generation','manifest_hash','articles')}))
 else:
  saved=verify_envelope(decode((args.work/'envelope.json').read_bytes()),k,minimum_generation=minimum)
  _,latest=current(k,saved['generation'])
  if (latest['generation'],latest['manifest_hash'])!=(saved['generation'],saved['manifest_hash']):raise ValueError('Editorial state changed; rebuild before promotion')
  print('Current editorial state verified for Pages promotion')

if __name__=='__main__':main()
