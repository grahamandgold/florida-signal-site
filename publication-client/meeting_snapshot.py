"""Reuses the existing meeting API; does not scrape or change collector schedules."""
import hashlib,json,re
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from urllib.parse import urlsplit
from bs4 import BeautifulSoup

ZONE=ZoneInfo('America/New_York')
def normalized(payload,*,now=None):
 now=now or datetime.now(timezone.utc)
 if not isinstance(payload,dict) or payload.get('partial') is not False or not isinstance(payload.get('meetings'),list):return None
 result=[]
 for m in payload['meetings']:
  try:
   verified=datetime.fromisoformat(m['verified_at'].replace('Z','+00:00'))
   if verified.utcoffset() is None or not 0<=(now-verified).total_seconds()<=36*3600:continue
   date=datetime.strptime(m['date'],'%Y-%m-%d').date()
   if date<now.astimezone(ZONE).date():continue
   url=m['details_url'];host=urlsplit(url)
   if host.scheme!='https' or host.hostname!='fortlauderdale.legistar.com' or not host.path.endswith('MeetingDetail.aspx'):continue
   title=m['title'];clock=m.get('time','').strip();starts=None
   if not isinstance(title,str) or len(title)>200:continue
   if clock:
    try:starts=datetime.combine(date,datetime.strptime(clock,'%I:%M %p').time(),tzinfo=ZONE)
    except ValueError:pass
   # An absent time stays absent even if the legacy API supplies 23:59.
   cancelled=bool(re.search(r'\bcancel[le]{1,2}d\b',title,re.I))
   result.append({'title':title,'date':date.isoformat(),'starts_at':starts.isoformat() if starts else '',
      'time_precision':'minute' if starts else 'date','verified_at':m['verified_at'],
      'status':'cancelled' if cancelled else 'scheduled','details_url':url,'agenda_available':m.get('agenda_available') is True})
  except (KeyError,TypeError,ValueError):continue
 return sorted(result,key=lambda m:(m['date'],m['starts_at'] or 'z',m['title'])) if result else None
def meeting_digest(payload):
 rows=normalized(payload)
 return hashlib.sha256(json.dumps(rows,sort_keys=True,separators=(',',':')).encode()).hexdigest() if rows is not None else None

def choose_snapshot(current,previous=None,*,now=None):
 rows=normalized(current,now=now)
 if rows is None:rows=normalized(previous,now=now)
 if rows is None:return None
 return {'partial':False,'meetings':[{'title':m['title'],'date':m['date'],
  'time':datetime.fromisoformat(m['starts_at']).strftime('%I:%M %p') if m['starts_at'] else '',
  'verified_at':m['verified_at'],'details_url':m['details_url'],'agenda_available':m['agenda_available']} for m in rows[:8]]}
def refresh_meetings(site,payload):
 rows=normalized(payload)
 if rows is None:return # Failure/partial/empty parser result retains previous snapshot.
 for page in [site/'index.html',site/'meetings/index.html']:
  if not page.is_file():continue
  doc=BeautifulSoup(page.read_text(),'html.parser')
  stage=doc.select_one('[data-ribbon-lane="meetings"] .ribbon-stage') if page.name=='index.html' and page.parent==site else doc.select_one('[data-meeting-list]')
  if stage is None:continue
  for item in list(stage.select('[data-ribbon-item],[data-calendar-item]')):
   link=item.select_one('a[href]')
   if link and urlsplit(link['href']).hostname=='fortlauderdale.legistar.com':item.decompose()
  for i,m in enumerate(rows[:8]):
   if m['status']=='cancelled':continue
   item=doc.new_tag('div' if page.parent==site else 'article',attrs={
    'data-ribbon-item' if page.parent==site else 'data-calendar-item':'','data-starts-at':m['starts_at'],
    'data-date':m['date'],'data-time-precision':m['time_precision'],'data-status':m['status'],'data-verified-at':m['verified_at']})
   item['class']='ribbon-item' if page.parent==site else 'meeting-item'
   if i and page.parent==site:item['hidden']=''
   link=doc.new_tag('a',href=m['details_url'],attrs={'class':'ribbon-title','target':'_blank','rel':'noopener'});link.string=m['title'];item.append(link)
   meta=doc.new_tag('p',attrs={'class':'ribbon-meta'});label=datetime.fromisoformat(m['date']).strftime('%a, %b. %-d')
   if m['starts_at']:label+=' · '+datetime.fromisoformat(m['starts_at']).strftime('%-I:%M %p')+' ET'
   else:label+=' · Time TBA'
   meta.string=label+(' · Agenda posted' if m['agenda_available'] else ' · Official calendar');item.append(meta);stage.insert(i,item)
  page.write_text(str(doc))
