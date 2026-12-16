"""Build share images from the finished approved reader, never the draft queue."""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

from bs4 import BeautifulSoup
from reader_edition import ARCHIVE, CARDS
import markets, story_visuals, homepage
from publishing_site import ORIGIN, stamp

ASSETS = "assets/site-20261129"
OUT = ASSETS + "/share/edition"
# Reader path, department, display headline, artwork, search description.
PAGES = [
    ("", "Broward County", "Follow early development plans in Fort Lauderdale.", "skyline",
     "Follow Broward development news through local reporting, property records and an interactive map of permits, deeds and planning requests."),
    ("news", "Local reporting", "Broward development news", "towers",
     "Read Florida Signal’s reporting on proposed projects, property sales and public spending in Broward County. Follow each story to its source."),
    ("research", "Research", "Where is Fort Lauderdale building?", "atlas",
     "Compare 86 Fort Lauderdale neighborhood areas, explore permit trends and inspect Broward parcels, aerial imagery and recorded deeds."),
    ("map", "Broward County", "Explore the records map", "atlas",
     "Explore Broward property records and Fort Lauderdale permit applications. Zoom to a neighborhood or select a pin to read the filing."),
    ("meetings", "Public meetings", "What’s on the agenda?", "street",
     "Check upcoming Fort Lauderdale meetings, public hearings and official agendas. Open the source before a vote."),
    ("about", "About us", "How Florida Signal reports a story", "street",
     "Meet Andrew Gillfillan and learn how Florida Signal uses public records to report on development across Broward County."),
    ("privacy", "Reader guide", "Your privacy and analytics choices", "water",
     "See how Florida Signal handles email subscriptions and website analytics, and how to change your choices."),
    ("newsletters", "Newsletters", "The Broward Lede", "water",
     "Choose The Broward Lede, Pre-Application Watch or Condo Watch for reporting on Broward development and Fort Lauderdale filings."),
    ("newsletters/condo-watch", "Newsletters", "Condo Watch", "skyline",
     "Follow selected Fort Lauderdale condo repair permits and notices of commencement with links to the public records. $399 per company per month."),
    ("nearby", "Broward County", "What’s nearby?", "atlas",
     "Explore nearby Broward deeds, easements and FAA cases, plus Fort Lauderdale plans and permit filings. Distances are calculated on your device."),
    ("search", "Fort Lauderdale", "Find an address", "water",
     "Look up Fort Lauderdale permit applications by address and check the underlying city records."),
    ("fort-lauderdale", "City research", "Fort Lauderdale development", "skyline", None),
    ("fort-lauderdale/neighborhoods", "Field map", "Fort Lauderdale neighborhoods", "atlas", None),
    ("fort-lauderdale/broward-record", "Public records", "The Broward Record", "water", None),
    ("fort-lauderdale/brand", "Brand guide", "Florida Signal artwork", "towers", "Download Florida Signal logos and editable social templates, and see how to credit the reporting."),
    ("fort-lauderdale/meetings", "Fort Lauderdale", "Meetings and hearings", "street", None),
    ("fort-lauderdale/method", "Sources and methods", "How we read the records", "towers", None),
    ("fort-lauderdale/storm", "Fort Lauderdale", "Storm and flood records", "water", None),
]
# Only use a custom treatment for the specific reviewed revision. Short lines
# refer to the application or proposal, never a new vote or a completed sale.
ART = {
    "rev_01M8S6BF8VGAQ6TACMJGK4454B": ("lots", None),
    "rev_01M8QT8PQ11SG8YXVCDKDEHVXH": ("ocean", "$1.1 million repair application at 2001 N. Ocean Blvd."),
    "rev_01M8QT8PQ1PN15XXF96VM6B388": ("beach", None),
    "rev_01M8QT8PQ1CXZ06RWNDTS0ACHA": ("$8.44M|proposed contract", "Staff recommend RTW for the city’s community shuttle"),
    "rev_01M8QT8PQ12Q5WFRT02A8M59C3": ("T3|FLL Airport", "$25.7 million proposed for rooftop air handlers"),
    "rev_01M8QT8PQ1E23WP154NJX61526": ("housing", "How Broward proposes to split $27 million for housing"),
    "rev_01M8QT8PQ1SSBPQGYA67CVYDVR": ("$10K|per home limit", "$300,000 proposed for Central City home repair grants"),
    "rev_01M8QT8PQ157G0H9YJWPYCPW1Y": ("1 year|maximum pause", "Broward weighs a pause on large data centers"),
    "rev_01M8S6BF8S417JM17278FKANTT": ("filings", "Sistrunk View drew 19 permit filings in two days"),
    "rev_01M8QT8PQ0C18KC125MYJZJQT9": ("federal", None),
    "rev_01M8S4PX3QVMR06TDXHEXJGTE9": ("300+|service requests", "Fort Lauderdale reports its response to November flooding"),
    "rev_01M8QT8PQ01E1BVW90J6CM5VFY": ("6|acres", "Uptown rezoning could allow homes and shops"),
    "rev_01M8QT8PQ0B98000JQRTTQ652K": ("2033|proposed end date", "The Adderley’s $8.4 million loan could be extended"),
}
ALT = {
    "skyline": "Fort Lauderdale skyline and waterways.",
    "cranes": "Construction cranes in downtown Fort Lauderdale.",
    "street": "Street scene on Las Olas Boulevard.",
    "water": "Aerial view of Fort Lauderdale homes and waterways.",
    "towers": "Office towers on Las Olas Boulevard.",
    "atlas": "Fort Lauderdale neighborhood boundaries with Coral Ridge, Victoria Park and Rio Vista labeled.",
    "beach": "Central Beach Alliance area outlined on the Fort Lauderdale map.",
    "ocean": "Location map of 2001 N. Ocean Blvd.",
    "federal": "Location map of 6000 N. Federal Highway.",
    "lots": "The deed covers 1769 SW 29th Avenue. The proposal includes both 1769 and 1841.",
    "housing": "Proposed split of $17 million for rentals, $5 million for down payments and $5 million for Village of the Arts.",
    "filings": "The city voided eight of the 19 filings on Nov. 30.",
}
ALIASES = {"newsletter": "", "newsletters/development-watch": "newsletters", "fort-lauderdale/graphics": "research", "fort-lauderdale/briefs": "news"}

def article_card(a):
    rev = a['revision_id']
    reviewed = ARCHIVE.get(a['article_id']) == rev
    title = a.get('display_headline') or a['headline']
    if reviewed and a['article_id'] in CARDS:
        title = CARDS[a['article_id']][1]
    art, override = ART.get(rev, ('type', None)) if reviewed else ('type', None)
    title = override or title
    coverage = markets.load()
    location = markets.place_label(a, coverage) or markets.home_market(coverage)['name']
    topic = (a.get('topic_display') or {}).get('label') or 'Reporting'
    media = a.get('media', [])
    # Only an image that is actually in this signed article may represent its site.
    photo = next((m for m in media if m.get('role') == 'photo'), None)
    place = None if photo else story_visuals.aerial(a,coverage)
    if photo or place:
        art = 'photo'
    credit = photo.get('credit') if photo else ''
    if place:
        credit = ('Regional view · ' if place['context'] else 'Aerial · ') + place['credit']
    date = BeautifulSoup(stamp(a['published_at']),'html.parser').get_text()
    desc = photo['alt'] if photo else place['alt'] if place else ALT.get(art,art.replace('|',' ') if '|' in art else '')
    return dict(art=art, title=title, label=location, topic=topic, date=date, credit=credit,
                photo=urlparse(photo['source_url']).path if photo else place['src'] if place else '',
                alt=f"{location} · {date}. {title} {desc}".strip())

def replace_head(file, url, image, alt, title=None, description=None, article=False):
    # Keep the signed story, maps, consent controls and all inline scripts intact.
    raw = file.read_text()
    opening, tail = raw.split('</head>',1)
    prefix, head = opening.split('<head>',1)
    soup = BeautifulSoup(head,'html.parser')
    def tag(key):
        field = 'property' if key.startswith('og:') else 'name'
        matches = soup.find_all('meta',attrs={field:key})
        for old in matches[1:]:
            old.decompose()
        if matches:
            return matches[0]
        node=soup.new_tag('meta',attrs={field:key})
        soup.append(node)
        return node
    description = description or tag('description').get('content')
    title = title or tag('og:title').get('content')
    if not title or not description:
        raise ValueError('Missing sharing text for '+str(file))
    if not article:
        soup.title.string = title
    for node in soup.select('link[rel=canonical],meta[property^="og:image"],meta[name^="twitter:image"]'):
        node.decompose()
    soup.append(soup.new_tag('link',rel='canonical',href=url))
    fields = {
        'description':description, 'og:title':title, 'og:description':description,
        'og:type':'article' if article else 'website', 'og:site_name':'Florida Signal',
        'og:url':url,'og:locale':'en_US','og:image':image,'og:image:secure_url':image,
        'og:image:width':'1200','og:image:height':'630','og:image:type':'image/jpeg','og:image:alt':alt,
        'twitter:card':'summary_large_image','twitter:title':title,'twitter:description':description,
        'twitter:image':image,'twitter:image:alt':alt,
    }
    for key,val in fields.items():
        tag(key)['content']=val
    for script in soup.select('script[src*="/analytics.js"]'):
        script['src']=script['src'].split('?')[0]+'?v=20261214-condo'
    schemas=soup.select('script[type="application/ld+json"]')
    if not schemas and not article:
        node=soup.new_tag('script',type='application/ld+json')
        node.string='{"@context":"https://schema.org","@type":"WebPage"}'
        soup.append(node)
        schemas=[node]
    for node in schemas:
        schema=json.loads(node.string)
        if schema.get('@type') in ('WebPage','WebSite','CollectionPage','DigitalDocument'):
            schema.update(url=url,name='Florida Signal' if url==ORIGIN+'/' else title,description=description,image=image)
        # The NewsArticle image remains the approved editorial media, separate
        # from typographic link artwork and archive illustrations.
        node.string=json.dumps(schema,ensure_ascii=False).replace('<','\\u003c')
    file.write_text(prefix+'<head>'+str(soup)+'</head>'+tail)

def main(root):
    publication=json.loads((root/'publication.json').read_bytes())
    jobs={}
    info={}
    for path,label,title,art,description in PAGES:
        if not path and homepage.MODE:
            title='Coming soon'
            description=None  # Use the public cover's description
        file=root/path/'index.html'
        key=path.replace('/','-') or 'home'
        jobs[key]=dict(art=art,title=title,label=label,alt=title+' '+ALT[art])
        page_title=BeautifulSoup(file.read_text(),'html.parser').title.get_text()
        if path=='research': page_title='Fort Lauderdale neighborhood research and parcels | Florida Signal'
        if path=='map': page_title='Broward records map and Fort Lauderdale permits | Florida Signal'
        if path=='news': page_title='Broward development news | Florida Signal'
        if path=='fort-lauderdale':page_title='Fort Lauderdale development and public records | Florida Signal'
        info[path]=(key,page_title,description)
    for a in publication['articles']:
        jobs[a['article_id']]=article_card(a)
    command=['node',str(Path(__file__).with_name('draw_cards.cjs')),str(root),OUT]
    generated=json.loads(subprocess.check_output(command,input=json.dumps(jobs).encode()))
    if generated.keys()!=jobs.keys() or len(set(generated.values()))!=len(jobs):
        raise ValueError('Incomplete share artwork')
    def url(key):
        filename=generated[key]
        if not re.fullmatch(r'[a-zA-Z0-9_-]+-[0-9a-f]{16}\.jpg',filename):
            raise ValueError('Invalid asset name')
        data=(root/OUT/filename).read_bytes()
        if not filename.endswith(hashlib.sha256(data).hexdigest()[:16]+'.jpg'):
            raise ValueError('Incorrect artwork hash')
        return ORIGIN+'/'+OUT+'/'+filename
    def apply(path, dest):
        key,title,desc=info[dest]
        page=root/(path if path.endswith('.html') else path+'/index.html' if path else 'index.html')
        if path!=dest and not desc:
            desc=BeautifulSoup((root/dest/'index.html').read_text(),'html.parser').find('meta',attrs={'name':'description'})['content']
        replace_head(page,ORIGIN+'/'+(dest+'/' if dest else ''),url(key),jobs[key]['alt'],title,desc)
    for dest in info:apply(dest,dest)
    if homepage.MODE:
        preview=root/homepage.READER/'index.html'
        replace_head(preview, ORIGIN+'/', url('home'), jobs['home']['alt'],
                     BeautifulSoup(preview.read_text(),'html.parser').title.get_text())
    for alias,dest in ALIASES.items():
        apply(alias,'newsletters' if homepage.MODE and alias=='newsletter' else dest)
    for file in (root/'fort-lauderdale/share').glob('*.html'):
        apply(file.relative_to(root).as_posix(),'research')
    for a in publication['articles']:
        key=a['article_id']
        path=a['canonical_path']
        # Preserve the signed social headline and dek for crawlers.
        replace_head(root/path.strip('/')/'index.html',ORIGIN+path,url(key),jobs[key]['alt'],article=True)
    print('Verified',len(jobs),'unique share cards')

if __name__=='__main__':
    main(Path(sys.argv[1]).resolve())
