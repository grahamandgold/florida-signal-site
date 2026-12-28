"""Production presentation for signed public rows, after article and meeting rendering."""
from pathlib import Path
from bs4 import BeautifulSoup as Soup
from datetime import datetime
from zoneinfo import ZoneInfo
import hashlib, html, json, re
from urllib.parse import urlsplit
import markets, homepage
import calls, front_page, snapshots, story_visuals

asset='assets/site-20261129'
VERSION='20270115' # Change with any edit to the shared styles or scripts.
# Every page preloads the headline and text faces, and nothing else.
FONTS=('archivo-latin-standard-normal.woff2','inter-latin-opsz-normal.woff2')
lock='/brand/florida-signal-logo-avatar-kit-2026-08-16/colorbar/'
compact=lock+'lockups/fs-lockup-compact-reverse-colorbar-760.png'
portal="https://billing.stripe.com/p/login/bJecN59U60tygrp6R4asg00"
ico={'home':'<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3Z"/>','nearby':'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>','map':'<path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/>','search':'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/>','menu':'<path d="M2 5h20M2 12h20M2 19h20"/>','x':'<path d="M4 4l16 16M4 20L20 4"/>','right':'<path d="M4 12h16m-7-7 7 7-7 7"/>','person':'<circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>','sheet':'<path d="M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h5"/>','deed':'<path d="M2 11 12 3l10 8M5 9v12h14V9M10 21v-7h4v7"/>','faa':'<path d="M2 12 10 9V5q2-6 4 0v4l8 3v3l-8-2v5l2 2v1l-4-1-4 1v-1l2-2v-5l-8 2z"/>','next':'<path d="m9 5 7 7-7 7"/>','permit':'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h4"/>','parcel':'<path d="m3 11 9-7 9 7M6 9v11h12V9M10 20v-6h4v6"/>','around':'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/>','areas':'<path d="M3 4h8v7H3zM13 4h8v11h-8zM3 13h8v7H3zM13 17h8v3h-8z"/>','trend':'<path d="M3 20h18M4 15l5-5 4 3 7-8m0 0h-5m5 0v5"/>','layers':'<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>','value':'<path d="M12 2v20M17 6.500C16 5 14.300 4.500 12 4.500c-2.800 0-4.800 1.300-4.800 3.600 0 5 9.800 2.300 9.800 7.300 0 2.500-2.100 4.100-5 4.100-2.500 0-4.500-.9-5.500-2.800"/>','plan':'<path d="M4 20V9l8-5 8 5v11M4 20h16M9 20v-6h6v6"/>','stage':'<path d="M4 6h5m-5 6h10M4 18h16"/><circle cx="12" cy="6" r="2"/><circle cx="17" cy="12" r="2"/>','share':'<path d="M12 15V3m0 0L8 7m4-4 4 4M5 12v8h14v-8"/>','saved':'<path d="M6 3h12v18l-6-4.500L6 21z"/>','date':'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2"/>'}
def icon(key):return f'<svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{ico[key]}</svg>'
def frag(s):return Soup(s,'html.parser')
def read(file):return frag(file.read_text())
def save(file,s):
    file.write_text(str(s),encoding='utf-8')

def brand():
 def word(text):return '<span>'+''.join('<span>'+l+'</span>' for l in text)+'</span>'
 return f'''<img class="ed-symbol" src="{lock}emblem/fs-emblem-reverse-color-256.png" width="44" height="46" alt="" fetchpriority="high"/><span class="ed-type" aria-hidden="true"><span class="ed-name">Florida <b>Signal</b></span><span class="ed-sig">{word('Development')} {word('Intelligence')}</span></span>'''

COMPANY='https://grahamandgold.com'
NAV=[('/news/','News'),('/research/','Intelligence'),('/newsletters/','Newsletters'),('/site-brief/','Site Brief')]
# Everything under Intelligence. Every address here is an existing page or a view inside one.
TOOLS=[
 ('Property research',[('/research/#parcel','Property lookup','Value, sales and lot lines','parcel'),('/search/','Permit search','What’s been filed at an address','permit'),('/nearby/','What’s nearby','Filings within a mile of any spot','around')]),
 ('Market research',[('/research/#neighborhoods','Compare neighborhoods','86 Fort Lauderdale areas','areas'),('/research/#today','Filing trends','What’s rising and what’s falling','trend'),('/fort-lauderdale/neighborhoods/','Maps and records','Permits, FAA and state filings','layers'),('/research/#value-universe','Property values','Values tied to permit applications','value')]),
 ('Government activity',[('/meetings/','Public meetings','What’s next, and how to watch','date'),('/research/?layer=plans#neighborhoods','Planning requests','Early proposals, before a permit','plan'),('/development/','Projects by stage','The last step we confirmed','stage')]),
 ('Your research',[('/research/#my-report','My Report','Records saved in this browser','saved'),('/graphics/','Graphics to share','Charts and maps to post','share')]),
]
# A page that isn't in the menu still shows which section it belongs to.
SECTIONS={'/meetings/':'/research/','/development/':'/research/','/nearby/':'/research/','/search/':'/research/','/fort-lauderdale/neighborhoods/':'/research/','/newsletters/condo-watch/':'/newsletters/'}

def shell(s,coverage,home=False):
 member = s.select_one("header a.header-member")
 s.body['data-edition']='front' if home else 'reader'
 for bar in s.select('.bottom-nav'):bar.decompose()
 s.head.append(frag(f'<link rel="stylesheet" href="/{asset}/edition.css?v={VERSION}"/><script defer src="/{asset}/edition.js?v={VERSION}"></script>'))
 for l in s.select('link[as=font]'):
  l.decompose()
 for name in FONTS:s.head.append(frag(f'<link rel="preload" as="font" type="font/woff2" href="/{asset}/fonts/{name}" crossorigin="anonymous"/>'))
 for l in s.select('link[rel=icon],link[rel=apple-touch-icon],link[rel=manifest],meta[name=theme-color]'):l.decompose()
 s.head.append(frag(f'<link rel="icon" href="/favicon.ico" sizes="48x48"/><link rel="icon" href="/{asset}/icons/icon-192.png" type="image/png" sizes="192x192"/><link rel="apple-touch-icon" href="/{asset}/icons/apple-touch-icon.png" sizes="180x180"/><link rel="manifest" href="/site.webmanifest"/><meta name="theme-color" content="#04111e"/>'))
 logo=brand()
 if homepage.MODE:s.body['data-cover-active']=''
 def links(items,drop):return ''.join(drop if url=='/research/' else f'<a href="{url}">{html.escape(label)}</a>' for url,label in items)
 def group(name,items,detail):return f'<div class="mm-group"><p>{name}</p>'+''.join(f'<a href="{url}">{icon(key)}<span>{html.escape(label)}'+(f'<small>{html.escape(note)}</small>' if detail else '')+'</span></a>' for url,label,note,key in items)+'</div>'
 def find(where):return f'<form action="/research/#parcel" class="mm-find" role="search" aria-label="Property lookup"><label for="{where}-address">Check any Broward address</label><div><input autocomplete="off" id="{where}-address" maxlength="120" name="address" placeholder="Street address or folio" required="" type="search"/><button type="submit">Look up</button></div></form>'
 view=f'<img alt="" decoding="async" height="720" loading="lazy" src="/{asset}/snapshots/city.svg" width="1200"/>' # The same drawing Intelligence opens with.
 panel=f'<span class="ed-split"><a href="/research/">Intelligence</a><details class="ed-drop"><summary aria-label="Intelligence tools" title="Intelligence tools"></summary><div class="ed-panel"><div class="mm-wrap"><div class="mm-lead"><a class="ed-overview" href="/research/">{view}<span>Florida Signal Intelligence<small>Choose a view set up for the work you do</small></span></a>{find("menu")}</div>'+''.join(group(*g,True) for g in TOOLS)+'</div></div></details></span>'
 listed=f'<a href="/research/">Intelligence</a>{find("phone")}<div class="ed-tools">'+''.join(group(*g,False) for g in TOOLS)+'</div>'
 s.header.replace_with(frag(f'''<header class="site-header ed-head">
 <a class="ed-brand" href="/" aria-label="Florida Signal home">{logo}</a>
 <a class="ed-place" href="/about/#coverage">Broward County</a>
 <nav class="ed-pages" aria-label="Main">{links(NAV,panel)}</nav>
 <a class="ed-find" href="/search/" aria-label="Search permits">{icon('search')}</a>
 {calls.header(bool(member))}
 <button type="button" class="ed-open" aria-label="Open menu" aria-haspopup="dialog" aria-controls="ed-menu" aria-expanded="false">{icon('menu')}</button>
 </header><dialog id="ed-menu" aria-label="Menu">
 <div class="ed-inner"><div class="ed-mast"><a class="ed-brand" href="/" aria-label="Florida Signal home">{logo}</a><button type="button" aria-label="Close menu" class="ed-close">{icon('x')}</button></div>
 <nav aria-label="All sections">{links([*NAV,('/about/','About')],listed)}</nav>
 {calls.header(bool(member)).replace('ed-sub','ed-trial').replace('"header"','"menu"')}
 {'<a class="ed-lede" href="/newsletters/#lede">Get the free newsletter</a>' if member else ''}</div></dialog>'''))
 if member:
  member.extract()
  s.select_one('#ed-menu nav').append(member)
  s.select_one('.ed-head')['data-account']='enabled'
  s.select_one('.ed-find').insert_before(frag(f'<a class="ed-account" aria-label="My Signal" href="/my-signal/">{icon("person")}<span>My Signal</span></a>'))
 footer(s)

def mark_section(s,path):
 """Show the current section in the menu. Runs last, after every page has its final address."""
 current='/research/' if path.startswith('/graphics/') else SECTIONS.get(path,'/news/' if path.startswith('/news/') else path)
 for link in s.select('.ed-pages a,#ed-menu nav a'):
  if link['href']==path:link['aria-current']='page'
  elif link['href']==current:link['aria-current']='true'
 for link in s.select('.ed-pages .ed-drop summary'):
  if current=='/research/':link['data-current']=''

def footer(s):
 # One footer for every page.
 links=[('/about/','About'),('/about/#methodology','How we report'),('/about/#corrections','Corrections'),('/about/#contact','Contact'),('/newsletters/','Newsletter'),('/site-brief/','Research inquiries'),('/advertise/','Advertise with us'),('/rss.xml','RSS'),('/privacy/','Privacy')]
 year=datetime.now(ZoneInfo('America/New_York')).year
 signup='<button class="ed-join" data-call="footer" data-signup="The Broward Lede" type="button">Get the free newsletter</button>' if s.select_one('#signup-dialog') else '<a class="ed-join" data-call="footer" href="/newsletters/#lede">Get the free newsletter</a>'
 s.footer.replace_with(frag(f'''<footer><div class="ed-foot"><a class="ed-footer-logo" aria-label="Florida Signal home" href="/"><img src="{compact}" width="760" height="159" alt="Florida Signal" loading="lazy"/></a>
<nav aria-label="Footer">{''.join(f'<a href="{url}">{html.escape(label)}</a>' for url,label in links)}</nav>
<p class="ed-letter"><span>Broward development news, every week.</span> {signup}</p>
<a class="ed-parent" href="{COMPANY}/"><img src="/{asset}/home/graham-gold-mark.svg" width="948" height="1000" alt="" loading="lazy"/><span><span>Florida Signal is part of</span><img src="/{asset}/home/graham-gold-wordmark.svg" width="751" height="67" alt="Graham &amp; Gold" loading="lazy"/></span></a>
<nav class="ed-company" aria-label="Graham &amp; Gold">{''.join(f'<a href="{COMPANY}{url}">{html.escape(label)}</a>' for url,label in (('/about.html','Meet the founder'),('/grahamfetch.html','GrahamFetch'),('/approach-to-ai.html','Our approach to AI'),('/contact.html','Contact the company')))}</nav>
<div class="ed-legal"><p class="small"><b>Newsroom</b> <a href="mailto:desk@thefloridasignal.com">desk@thefloridasignal.com</a></p><p class="small"><b>Company</b> <a href="mailto:info@grahamandgold.com">info@grahamandgold.com</a></p><p class="small">© {year} Graham &amp; Gold LLC</p></div></div></footer>'''))

def pick_media(article,out):
    # Follow the signed photo order used by the article and its share card.
    for item in article.get('media') or []:
        if item.get('role') != 'photo': continue
        if not item.get('credit'): continue
        if not item.get('alt'):continue
        url=urlsplit(item.get('source_url',''))
        if (url.scheme,url.netloc)!=('https','thefloridasignal.com') or url.query or url.fragment:continue
        match=re.fullmatch(r'/assets/editorial/([a-f0-9]{64})\.(jpg|png|webp)',url.path)
        if not match or match[1]!=item.get('sha256'):continue
        file=out/url.path[1:]
        if not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest()!=match[1]:continue
        return url.path,html.escape(item['alt']),html.escape(item['credit'])
    return None


def apply_edition(out, feed, featured=None):
    from interior import prepare
    base=out=Path(out)
    coverage=markets.load()
    markets.validate_routes(out,coverage)
    markets.configure_directory(out,coverage,[markets.location(a,coverage) for a in feed['articles']])
    articles={a['article_id']:a for a in feed['articles']}
    today=front_page.today()
    member_page=base/'my-signal/index.html'
    if member_page.is_file():
     account=read(member_page)
     shell(account,coverage)
     account.select_one('.ed-account')['aria-current']='page'
     account.select_one('.member-main').append(frag(f'<p class="account-help"><a href="/nearby/">Explore Nearby</a> <a href="{portal}" rel="noreferrer">Manage subscription with Stripe</a></p>'))
     save(member_page,account)
    photos={k:pick_media(a,out) for k,a in articles.items()}
    places={k:story_visuals.aerial(a,coverage,out) for k,a in articles.items() if not photos[k]}
    for file in (base/'news').glob('fsa_*/index.html'):
     page=read(file);a=articles[file.parent.name]
     shell(page,coverage)
     markets.tag(page.article,markets.location(a,coverage))
     view=places.get(a['article_id'])
     if view and not page.article.select_one('figure.article-photo'):
      page.article.h1.insert_after(frag(story_visuals.figure(view)))
     save(file,page)
    cards=front_page.Cards(coverage,places,photos,today)
    home=read(base/'index.html')
    shell(home,coverage,True)
    front_page.home(home,feed['articles'],cards,featured)
    snapshots.install(out,home,articles)
    calls.install(home,bool(home.select_one('.ed-account')),today)
    save(base/'index.html',home)
    file=base/'development/index.html'
    if file.is_file():
     doc=read(file)
     shell(doc,coverage)
     front_page.development(doc,feed['articles'],cards)
     save(file,doc)
    file=base/'news/index.html'
    doc=read(file)
    shell(doc,coverage)
    markets.news_filter(doc,feed['articles'],coverage)
    for card in doc.select('main .story-list article'):
     a=next(x for x in feed['articles'] if x['canonical_path']==card.select_one('h3 a')['href'])
    save(file,doc)
    prepare(base,feed,shell,coverage)
