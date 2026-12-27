"""Production presentation for signed public rows, after article and meeting rendering."""
from pathlib import Path
from bs4 import BeautifulSoup as Soup
import hashlib, html, json, re
from urllib.parse import urlsplit
import markets, homepage
import story_visuals
from intelligence import previews

asset='assets/site-20261129'
font='archivo-latin-standard-normal.woff2'
lock='/brand/florida-signal-logo-avatar-kit-2026-08-16/colorbar/'
compact=lock+'lockups/fs-lockup-compact-reverse-colorbar-2470.png'
portal="https://billing.stripe.com/p/login/bJecN59U60tygrp6R4asg00"
ico={'home':'<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3Z"/>','nearby':'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>','map':'<path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/>','search':'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/>','menu':'<path d="M2 5h20M2 12h20M2 19h20"/>','x':'<path d="M4 4l16 16M4 20L20 4"/>','right':'<path d="M4 12h16m-7-7 7 7-7 7"/>','person':'<circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>','sheet':'<path d="M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h5"/>','deed':'<path d="M2 11 12 3l10 8M5 9v12h14V9M10 21v-7h4v7"/>','faa':'<path d="M2 12 10 9V5q2-6 4 0v4l8 3v3l-8-2v5l2 2v1l-4-1-4 1v-1l2-2v-5l-8 2z"/>','next':'<path d="m9 5 7 7-7 7"/>','date':'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2"/>'}
def icon(key):return f'<svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{ico[key]}</svg>'
def frag(s):return Soup(s,'html.parser')
def read(file):return frag(file.read_text())
def save(file,s):
    file.write_text(str(s),encoding='utf-8')

def mobile_navigation(s):
 # Keep the Nearby shortcut on stories as well as the homepage. Reader
 # accounts use the separate, gated header link even on narrow screens.
 existing=s.select_one('.bottom-nav')
 if not existing and not s.select_one('#nb-reporting, .member-main'):
  return
 selected=existing and existing.select_one('a[aria-current="page"]')
 current=selected['href'] if selected else '/nearby/' if s.select_one('#nb-reporting') else None
 links=[('/', 'Home', 'home'), ('/news/', 'News', 'sheet'), ('/nearby/', 'Nearby', 'nearby'),
        ('/map/', 'Map', 'map'), ('/search/', 'Search', 'search')]
 bar=s.new_tag('nav',attrs={'class':'bottom-nav','aria-label':'Mobile primary navigation'})
 for href,label,symbol in links:
  link=frag(f'<a href="{href}">{icon(symbol)}<span>{label}</span></a>').a
  if current==href:link['aria-current']='page'
  bar.append(link)
 if existing:existing.replace_with(bar)
 else:s.footer.insert_after(bar)

def brand():
 def word(text):return '<span>'+''.join('<span>'+l+'</span>' for l in text)+'</span>'
 return f'''<img class="ed-symbol" src="{lock}emblem/fs-emblem-reverse-color-256.png" width="44" height="46" alt="" fetchpriority="high"/><span class="ed-type" aria-hidden="true"><span class="ed-name">Florida <b>Signal</b></span><span class="ed-sig">{word('Development')} {word('Intelligence')}</span></span>'''

def shell(s,coverage,home=False):
 member = s.select_one("header a.header-member")
 s.body['data-edition']='front' if home else 'reader'
 s.head.append(frag(f'<link rel="stylesheet" href="/{asset}/edition.css?v=20261215cover"/><script defer src="/{asset}/edition.js?v=20261215cover"></script>'))
 for l in s.select('link[as=font]'):
  if 'archivo' in l['href']:l['href']=f'/{asset}/fonts/{font}'
 for l in s.select('link[rel=icon]'):l['href']=lock+'icons/favicon-32.png'
 logo=brand()
 route='#broward-map' if home else ('/map/' if homepage.MODE else '/#broward-map')
 trial='#newsletters' if home else ('/newsletters/' if homepage.MODE else '/#newsletters')
 if homepage.MODE:s.body['data-cover-active']=''
 links=[('/news/','News'),(route,'Records map'),('/nearby/','Nearby'),('/research/','Research'),('/meetings/','Meetings'),('/newsletters/','Newsletters'),('/about/','About')]
 def render_links(items):
  return ''.join(f'<a href="{url}">{label}</a>' for url,label in items)
 nav=render_links([(url,label) for url,label in links if label not in ('Research','About')])
 drawer=render_links(links).replace('</a>',icon('next')+'</a>')
 s.header.replace_with(frag(f'''<header class="site-header ed-head">
 <a class="ed-brand" href="/" aria-label="Florida Signal home, Development Intelligence">{logo}</a>
 <nav class="ed-pages" aria-label="Main navigation">{nav}</nav>
 <a class="ed-find" href="/search/" aria-label="Search records">{icon('search')}</a>
 <button class="ed-sub" type="button" data-signup="The Florida Lede">Free newsletter</button>
 <button type="button" class="ed-open" aria-label="Open menu" aria-haspopup="dialog" aria-controls="ed-menu" aria-expanded="false">{icon('menu')}</button>
 </header><dialog id="ed-menu" aria-label="Florida Signal navigation">
 <div class="ed-inner"><div class="ed-mast"><a class="ed-brand" href="/" aria-label="Florida Signal home, Development Intelligence">{logo}</a><button type="button" aria-label="Close menu" class="ed-close">{icon('x')}</button></div>
 <form role="search" action="/search/" class="ed-search"><input aria-label="Search an address" placeholder="Search an address" type="search" name="q" required maxlength="80"/><button aria-label="Search addresses" type="submit">{icon("search")}</button></form>
 <nav aria-label="Browse Florida Signal">{drawer}</nav>
 <a class="ed-bill" href="{portal}">{icon("person")} Manage subscription <span>Stripe billing</span></a>
 <a class="ed-trial" href="{trial}">Explore subscriptions {icon('right')}</a></div></dialog>'''))
 mobile_navigation(s)
 if member:
  member.extract()
  s.select_one('#ed-menu nav').append(member)
  s.select_one('.ed-head')['data-account']='enabled'
  s.select_one('.ed-find').insert_before(frag(f'<a class="ed-account" aria-label="My Signal" href="/my-signal/">{icon("person")}<span>My Signal</span></a>'))
 for link in s.select('.ed-pages a[href="/nearby/"]'):
  link.insert(0,frag(icon('nearby')))
 footer(s)
def footer(s):
 # One footer for every page. The contact address appears once.
 rss=s.footer.nav.select_one('a[href="/rss.xml"]') if s.footer.nav else None
 links=[('/newsletters/','Newsletters'),('/research/','Research'),('/about/','About & methodology'),('/privacy/','Privacy'),(portal,'Manage subscription')]
 current=s.footer.nav.select_one('[aria-current]') if s.footer.nav else None
 s.footer.replace_with(frag(f'''<footer><a class="ed-footer-logo" aria-label="Florida Signal home" href="/"><img src="{compact}" width="2470" height="540" alt="Florida Signal" loading="lazy"/></a>
<nav aria-label="Footer navigation">{''.join(f'<a href="{url}">{html.escape(label)}</a>' for url,label in links)}<a href="mailto:desk@thefloridasignal.com">desk@thefloridasignal.com</a></nav>
<p class="small">A Graham &amp; Gold company. © 2026 Graham &amp; Gold LLC</p></footer>'''))
 if rss:s.footer.nav.append(rss.extract())
 for link in s.footer.nav.select('a'):
  if current and link['href']==current.get('href'):link['aria-current']='page'
def picture(path,alt,caption,lead=False):
 return f'''<span class="ed-visual"><img src="{path}" alt="{alt}" loading="{'eager' if lead else 'lazy'}" fetchpriority="{'high' if lead else 'auto'}"/><span class="ed-credit">{caption}</span></span>'''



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


# Reviewed art and front-page copy are invalidated by withdrawal or a new revision.
ARCHIVE={
    "fsa_01M8Q51CJ2D1DDRVZ16M1WSW1T": "rev_01M8QT8PQ11SG8YXVCDKDEHVXH",
    "fsa_01M8Q51CJ2B3YD8AHBH3DCPRV1": "rev_01M8QT8PQ1PN15XXF96VM6B388",
    "fsa_01M8Q3HK19Y7TYN330BRJWVCHX": "rev_01M8QT8PQ1CXZ06RWNDTS0ACHA",
    "fsa_01M8Q3HK19XBCHBGEN0TDQ9HBK": "rev_01M8QT8PQ12Q5WFRT02A8M59C3",
    "fsa_01M8Q3HK19WYTZ4AD4VX80XHFE": "rev_01M8QT8PQ1E23WP154NJX61526",
    "fsa_01M8Q3HK18QANC23FXDGT9NNG3": "rev_01M8QT8PQ1SSBPQGYA67CVYDVR",
    "fsa_01M8Q3HK18Q23Q97F0M8QMGS3W": "rev_01M8QT8PQ157G0H9YJWPYCPW1Y",
    "fsa_01M8Q3HK18Y6HKSVFWWPVEMTA3": "rev_01M8S6BF8VGAQ6TACMJGK4454B",
    "fsa_01M8Q3HK18J09H0RJ6XJD7QEGQ": "rev_01M8S6BF8S417JM17278FKANTT",
    "fsa_01M8Q3HK18YE73423CDV6G6YF7": "rev_01M8QT8PQ0C18KC125MYJZJQT9",
    "fsa_01M8Q3HK18GMQAD7HWKZPTG1AK": "rev_01M8S4PX3QVMR06TDXHEXJGTE9",
    "fsa_01M8Q3HK18H406JYF4WAAD3T28": "rev_01M8QT8PQ01E1BVW90J6CM5VFY",
    "fsa_01M8Q3HK18W9CH4PAW60PPPR82": "rev_01M8QT8PQ0B98000JQRTTQ652K",
    "fsa_01M8Q3HK18ADBA4739BWWFK08E": "rev_01M8S4PX3M85R1E7YRHQY8TYPK"
}
CURATED=[
    "fsa_01M8Q3HK18Y6HKSVFWWPVEMTA3",
    "fsa_01M8Q3HK18W9CH4PAW60PPPR82",
    "fsa_01M8Q3HK18H406JYF4WAAD3T28",
    "fsa_01M8Q3HK18YE73423CDV6G6YF7",
    "fsa_01M8Q3HK18J09H0RJ6XJD7QEGQ",
    "fsa_01M8Q51CJ2B3YD8AHBH3DCPRV1"
]
MAP_TOOLS='<div aria-label="Move the map" class="ed-map-tools" hidden="" role="group">\n<button aria-controls="fs-record-map" aria-label="Zoom out" type="button">−</button>\n<button aria-controls="fs-record-map" aria-label="Zoom in" type="button">+</button><button aria-controls="ed-expanded-key" aria-expanded="false" class="ed-show" type="button">Map key</button>\n<button aria-controls="fs-record-map" aria-label="Reset map to the default view" type="button">Reset view</button></div>'
MAP_KEY='<aside aria-label="Record key" class="ed-key" id="ed-expanded-key"><div><strong>Record key</strong><span>Zoom in to see individual records.</span></div><div><span><i aria-hidden="true" class="key-circle"></i>Application</span><span><i aria-hidden="true" class="key-diamond"></i>$500K+ declared</span><span><i aria-hidden="true" class="key-triangle"></i>Demolition</span><span><i aria-hidden="true" class="key-bolt"></i>Storm</span><span><i aria-hidden="true" class="key-square"></i>Deeds</span><span><i aria-hidden="true" class="key-bar"></i>Easements</span><span><i aria-hidden="true" class="key-cross"></i>FAA / cranes</span><span><i aria-hidden="true" class="key-hexagon"></i>Environment</span></div></aside>'
CARDS={
'fsa_01M8Q3HK18Y6HKSVFWWPVEMTA3':('Fort Lauderdale','A $1.05 million deed. Nine days later, a plan for 38 townhouses.','The proposal spans two lots on SW 29th Avenue. The recorded sale covered one of them.'),
'fsa_01M8Q3HK18W9CH4PAW60PPPR82':('The Adderley','Inside the proposal to extend an $8.4 million loan to 2033'),
'fsa_01M8Q3HK18H406JYF4WAAD3T28':('Uptown','The proposal to rezone six acres for homes and shops'),
'fsa_01M8Q3HK18YE73423CDV6G6YF7':('North Federal Hwy.','345 apartments proposed for a Fort Lauderdale office site'),
'fsa_01M8Q3HK18J09H0RJ6XJD7QEGQ':('Sistrunk Boulevard','19 permit filings in two days at Sistrunk View. The city voided eight.'),
'fsa_01M8Q51CJ2B3YD8AHBH3DCPRV1':('Central Beach','What $690,000 in grants could fund on the Hall of Fame waterfront')}

def front_order(articles, featured=None):
    # Fresh stories and approved corrections precede the curated archive.
    live={a['article_id']:a for a in articles}
    fresh=[k for k,a in live.items() if ARCHIVE.get(k)!=a['revision_id']]
    chosen=[k for k in CURATED if k in live]
    ordered=list(dict.fromkeys(([featured] if featured in live else [])+fresh+chosen))
    return ordered[:6] or list(live)[:6]

# Match only the five December briefs. Store fingerprints so this public
# checkout never needs draft identifiers, story text or editorial access.
DECEMBER_BRIEFS = frozenset({
    "1709a8f271a587020235411be38e347be8ebe6f844d6e639d6f3b2870fc121e0",
    "50752fad800f3345e94a99a6a08e0a1d2b4d03258aa65e0967416e049a821056",
    "6bf96f8476fe45341a200fc106ef16d865686b14617c01e883c256f166d615a4",
    "bb4fef220dabe74fa61493b3c1d5fedd987ecce898d9382d49b5b5048b963599",
    "f2df84242d2777430bb8b31dcd3febeb8bc8328c40d42a23858ede708f236d56",
})

def section_label(articles):
    # An existing November story is also awaiting a corrected revision.
    # A routine snapshot refresh can't count as that approval.
    released = {hashlib.sha256(a['article_id'].encode()).hexdigest()
                for a in articles if ARCHIVE.get(a['article_id']) != a['revision_id']}
    return 'Latest' if DECEMBER_BRIEFS <= released else 'More reporting'

def apply_edition(out, feed, featured=None):
    from interior import prepare
    base=out=Path(out)
    coverage = markets.load()
    markets.validate_routes(out,coverage)
    scopes = {a['article_id']:markets.location(a,coverage) for a in feed['articles']}
    markets.configure_directory(out,coverage,scopes.values())
    member_page=base/'my-signal/index.html'
    if member_page.is_file():
     account=read(member_page)
     shell(account,coverage)
     # Keep reader authentication separate from signup or marketing scripts.
     account.select_one('.ed-sub').replace_with(frag('<a class="ed-sub" href="/newsletters/#lede">Free newsletter</a>'))
     account.select_one('.ed-account')['aria-current']='page'
     account.select_one('.member-main').append(frag(f'<p class="account-help"><a href="/nearby/">Explore Nearby</a> · <a href="/#intelligence">Intelligence</a> · <a href="{portal}" rel="noreferrer">Manage subscription with Stripe</a></p>'))
     save(member_page,account)
    public={a['article_id']:a for a in feed['articles']}
    order=front_order(feed['articles'],featured)
    treatment={k:v for k,v in CARDS.items() if k in public and ARCHIVE[k]==public[k]['revision_id']}
    if not order:
        prepare(base,feed,shell,coverage)
        return  # The regular publication renderer already built the empty state.
    heading=section_label(public.values())
    photos={k:pick_media(a,out) for k,a in public.items()}
    places={k:story_visuals.aerial(a,coverage,out) for k,a in public.items() if not photos[k]}
    def visual(k):
     if photos[k]:return photos[k]
     v=places[k]
     if not v:return None
     return v['src'],v['alt'],('Regional view · ' if v['context'] else 'Aerial · ')+v['credit']
    def layout(k):
     a=public[k]
     display=treatment.get(k)
     label=markets.place_label(a,coverage,display[0] if display else None)
     if not label:label=scopes[k][0][2] if len(scopes[k])==1 else 'Florida Signal'
     rest=display[1:] if display else (html.escape(a.get('display_headline') or a['headline']),)
     return (html.escape(label),*rest)
    lead=order[0]
    info=layout(lead)
    topic,display=info[:2]
    deck=info[2] if len(info)>2 else html.escape(public[lead].get('dek') or '')
    media=visual(lead)
    lead_size=story_visuals.lead_size(public[lead],places.get(lead)) if media else 'text'
    leadart=picture(*media,lead=True) if media else ''
    articles={}
    for file in (base/'news').glob('fsa_*/index.html'):
     a=read(file)
     shell(a,coverage)
     key=file.parent.name
     markets.tag(a.article,scopes[key])
     view=places.get(key)
     if view and not a.article.select_one('figure.article-photo'):
      a.article.h1.insert_after(frag(story_visuals.figure(view)))
     if key in order:
      articles[key]=(public[key]['canonical_path'],a)
      if key in treatment:
       a.article.select_one('.meta').insert_after(frag('<p class="ed-historical">This story reflects records available at publication.</p>'))
     save(file,a)
    assert set(articles)==set(order)
    file=base/'index.html'
    s=read(file)
    shell(s,coverage,True)
    for text in s.select_one('#seen-early').find_all(string=True):
     if 'The city lists a ' in text:text.replace_with(text.replace('The city lists a ','The city lists an '))
    s.title.string="Florida Signal | Broward development news and public records"
    s.select_one('#latest-intelligence').find_next_sibling('script').decompose()
    for selector in ['#latest-intelligence','.fs-map-preview','.fs-jump']:
     s.select_one(selector).decompose()
    hero=s.select_one('.fs-lead').extract()
    hero.h1.name='h2'
    promise=hero.select_one('.fs-title').extract()
    trial=hero.select_one('.fs-buttons .fs-primary').extract()
    hero.select_one('.fs-aerial').decompose()
    hero.select_one('.fs-copy')['class']=['ed-promise']
    hero.select_one('.fs-buttons').decompose()
    hero.select_one('.fs-audience').decompose()
    products=s.select_one('#newsletters').extract()
    price=html.escape(products.select_one('.fs-paid .fs-rate strong').get_text(strip=True))
    news=products.select_one('.fs-art-note')
    news.select('p')[-1].string='The A1A beach scene and the Condo Watch cover are AI-generated illustrations. The request and envelope graphics illustrate the reporting process. None depict proposed buildings.'
    meet=s.select_one('#meetings-strip').extract()
    # Avoid the older unresolved spelling in the rotating headline. Leave the signed story unmodified.
    for item in meet.select('[data-ribbon-lane=headlines] [data-ribbon-item]'):
     if public.get('fsa_01M8Q51CJ2D1DDRVZ16M1WSW1T',{}).get('revision_id')==ARCHIVE['fsa_01M8Q51CJ2D1DDRVZ16M1WSW1T'] and item.select_one('a[href*="D1DDRVZ16M1WSW1T"]'):item.decompose()
    tools=s.select_one('.fs-reader').extract()
    search=tools.select_one('.search-entry').extract()
    tools['id']='ed-records'
    tools.select_one('.fs-text-links').append(frag('<a class="text-link" href="/nearby/">What’s nearby? →</a>'))
    markets.configure_map(tools,coverage)
    tools.select_one('#home-map-title').string='Records map'
    tools.select_one('#broward-map')['aria-label']='Interactive map'
    data=json.loads((base/asset/'broward-sample.json').read_text())
    samples=[('permits','sheet',f"{len(data['permits'])} permit filings",'Fort Lauderdale','Dec. 7–12'),('sales','deed',f"{len(data['sales'])} deeds",'Broward','June 18–Dec. 8'),('planning','map',f"{len(data['planning'])} mapped requests",'Fort Lauderdale','Nov. 11–Dec. 10'),('faa','faa',f"{len(data['faa'])} FAA filings",'Broward','Oct. 2–Dec. 7')]
    def sampleplace(city):
     return '<span>'+city+'</span>'
    rail=''.join(f'<a href="#broward-map" data-sample="{key}"><span><strong>{icon(pic)}{number}</strong><small>{sampleplace(city)}<span>Sample · {date}<span class="sr-only">, 2026</span></span></small></span></a>' for key,pic,number,city,date in samples)
    strip=frag(f'''<div class="ed-wire"><div class="fs-frame"><nav aria-label="Selected 2026 map samples" id="ed-scroll">{rail}</nav><button class="ed-next" aria-label="Next map sample" aria-controls="ed-scroll">{icon("next")}</button></div></div>''')
    tools.select_one('.fs-coverage').append(strip)
    def date(key):
     d=articles[key][1].article.select_one('.meta time')
     return f'<time datetime="{d["datetime"]}">{d.get_text(strip=True)}</time>'
    def row(key,topic,title):
     href=articles[key][0]
     return f'<article class="ed-row" data-revision-id="{public[key]["revision_id"]}"><a href="{href}"><span class="ed-row-info"><span class="ed-tag">{topic}</span>{date(key)}</span><span class="ed-h" role="heading" aria-level="3">{title}</span></a></article>'
    def card(k):return row(k,*layout(k)[:2])
    rows=''.join(card(k) for k in order[1:])
    front=frag(f'''<section id="latest-intelligence" class="ed-cover fs-frame" aria-label="Latest stories" tabindex="-1">
    <div class="ed-top"><article class="ed-lead" data-image="{lead_size}" data-revision-id="{public[lead]['revision_id']}"><a href="{articles[lead][0]}">{leadart}
    <div class="ed-title"><div class="ed-line"><span class="ed-tag">{topic}</span>{date(lead)}</div>
    <h1>{display}</h1>
    <p>{deck}</p>
    </div></a></article>
    <aside class="ed-offer" aria-label="Pre-Application Watch">
      <div>{promise}<p class="ed-benefit">Each Monday, get filings, owners and permit history.</p></div>
      <div>{trial}<small><span>Pre-Application Watch</span> <span>{price}/month after trial</span></small></div>
    </aside></div>
    <div class="ed-side"><div class="ed-label"><h2>{heading}</h2><a href="/news/">All news {icon("right")}</a></div>{rows}</div></section>''')
    extras=frag('<div class="fs-reader ed-agenda"><div class="fs-frame"><h2>Meeting calendar</h2></div></div>').div
    extras.append(meet)
    moretools=frag('<div class="fs-frame fs-tools"></div>').div
    moretools.append(search)
    extras.append(moretools)
    target=s.select_one('.fs-band')
    tasks=frag(f'''<nav aria-label="Explore public records" class="fs-frame ed-tasks">
    <a href="/search/">{icon('search')}Check an address</a>
    <a href="/nearby/">{icon('nearby')}What’s nearby?</a>
    <a href="/research/#neighborhoods">{icon('deed')}Compare neighborhoods</a>
    <a href="/fort-lauderdale/meetings/">{icon('date')}Upcoming decisions</a></nav>''')
    promo=previews(public,coverage,places)
    if promo:
     s.head.append(frag(f'<link rel="stylesheet" href="/{asset}/intelligence.css"/><script defer src="/{asset}/intelligence.js"></script>'))
    if (homepage.MODE or not promo) and member_page.is_file():
     account.select_one('.account-help a[href="/#intelligence"]')['href']='/newsletters/'
     save(member_page,account)
    for component in [frag(promo) if promo else None,front,tasks,tools,products,extras,hero]:
     if component:target.insert_before(component)
    for card,k in zip(s.select('.ed-lead,.ed-row'),order):
        markets.tag(card,scopes[k])
    frame=s.select_one('#fs-record-map')
    frame.insert_before(frag(MAP_TOOLS))
    frame.insert_after(frag(MAP_KEY))
    s.head.append(frag(f'<link rel="stylesheet" href="/{asset}/symbols.css"/>'))
    script=next(el for el in s.select('script') if 'function styleEmbed()' in (el.string or ''))
    script.replace_with(frag(f'<script src="/{asset}/edition-map.js"></script>'))
    save(file,s)
    for rel in ['news/index.html','search/index.html','newsletters/index.html','research/index.html','about/index.html','privacy/index.html','newsletters/condo-watch/index.html']:
     path=base/rel
     if not path.is_file():continue
     other=read(path)
     if other.header and other.footer and other.header.select_one('#menu-toggle'):
      shell(other,coverage)
      if rel == "news/index.html":markets.news_filter(other,feed["articles"],coverage)
      save(path,other)
    prepare(base,feed,shell,coverage)
