"""Build a public static artifact from the private journal's bounded projection.

Never accepts an article export as publication authority. The caller supplies a
clean public-only shell, not the private review folder. No network or deploy.
"""
from copy import deepcopy
from datetime import datetime, timezone, timedelta
from email.utils import format_datetime
from html import escape as E
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo
import fcntl, hashlib, json, re, shutil, tempfile
import xml.etree.ElementTree as X
from bs4 import BeautifulSoup
import wire_adapter as W
import markets
from functools import lru_cache

ORIGIN='https://thefloridasignal.com'
FREE_WEEKLY_DISPLAY_NAME='The Broward Lede'
SM='http://www.sitemaps.org/schemas/sitemap/0.9'
NEWS='http://www.google.com/schemas/sitemap-news/0.9'
X.register_namespace('',SM); X.register_namespace('news',NEWS)

def fragment(s): return BeautifulSoup(s,'html.parser')
def title(a): return a.get('display_headline') or a['headline']
def asset_url(url):return url[len(ORIGIN):] if url.startswith(ORIGIN+'/assets/') else url
def media_file(m):
    ext='png' if m.get('role')=='web_feature' else {'image/jpeg':'jpg','image/png':'png'}.get(m.get('mime_type'))
    digest=m.get('sha256','')
    if not ext or not re.fullmatch(r'[a-f0-9]{64}',digest):raise ValueError('Invalid immutable article media')
    name=digest+'.'+ext
    if m.get('source_url')!=ORIGIN+'/assets/editorial/'+name:raise ValueError('Article media URL must match its exact bytes')
    return name
def photo_figure(m, *, home=False):
    width=m.get('width');height=m.get('height')
    if not isinstance(width,int) or not isinstance(height,int) or min(width,height)<=0:raise ValueError('Photo needs native dimensions')
    attrs=' width="'+str(width)+'" height="'+str(height)+'" style="max-width:min(100%,'+str(width)+'px);height:auto"'
    image='<img loading="lazy" src="'+E(asset_url(m['source_url']),quote=True)+'" alt="'+E(m['alt'],quote=True)+'"'+attrs+'>'
    caption=('Photo: '+m['credit']) if home and m.get('credit') else m.get('caption','')
    return '<figure class="'+('home-news-photo' if home else 'article-photo')+'">'+image+('<figcaption>'+E(caption)+'</figcaption>' if caption else '')+'</figure>'
def stamp(value, *, exact=False):
    d=W.instant(value).astimezone(ZoneInfo('America/New_York'))
    label=d.strftime('%b. %-d, %Y')
    return '<time datetime="'+E(value,quote=True)+'"'+('' if exact else ' data-story-time="published"')+'>'+E(label)+'</time>'
@lru_cache(maxsize=1)
def coverage():
    return markets.load()

def labels(a):
    return ' · '.join(E(x) for x in [markets.place_label(a, coverage()),
                     a.get('topic_display',{}).get('label'),a['stage_label'].replace('_',' ')] if x)

def block(b):
    kind=b['type']
    if kind=='paragraph': return '<p>'+E(b['text'])+'</p>'
    if kind=='heading': return '<h2>'+E(b['text'])+'</h2>'
    if kind=='callout':
        label={'whats_next':"What's next",'what_to_watch':'What to watch'}.get(b.get('kind'),b.get('kind','What to know').replace('_',' ').capitalize())
        return '<aside class="editorial-callout"><strong>'+E(label)+'</strong><p>'+E(b['text'])+'</p></aside>'
    if kind=='list': return '<ul>'+''.join('<li>'+E(x)+'</li>' for x in b['items'])+'</ul>'
    if kind=='quote': return '<blockquote><p>'+E(b['text'])+'</p>'+('<cite>'+E(b['attribution'])+'</cite>' if b.get('attribution') else '')+'</blockquote>'
    if kind=='record_trail':
        rows=''.join('<tr><td><strong>'+E(x['native_id'])+'</strong><br>'+E(x['label'])+'</td><td>'+('No value stated' if x.get('stated_value') is None else '$'+format(x['stated_value'],',.0f'))+'</td></tr>' for x in b['items'])
        return '<section class="editorial-record-trail"><h2>'+E(b.get('label','Record trail'))+'</h2><table><thead><tr><th scope="col">Filing</th><th scope="col">Stated value</th></tr></thead><tbody>'+rows+'</tbody></table></section>'
    # New block variants require an explicit renderer, never a silent omission.
    raise ValueError('Unsupported article block: '+kind)

def metadata(s,a):
    url=ORIGIN+a['canonical_path']; s.title.string=a['headline']+' | Florida Signal'
    for node in s.select('link[rel=canonical],meta[property^="og:"],meta[property^="article:"],meta[name^="twitter:"],script[type="application/ld+json"]'): node.decompose()
    description=s.find('meta',attrs={'name':'description'})
    if not description: description=s.new_tag('meta',attrs={'name':'description'});s.head.append(description)
    description['content']=a['dek']
    canonical=s.new_tag('link',rel='canonical',href=url);s.head.append(canonical)
    images=[m['source_url'] for m in a['media'] if m.get('role') in {'web_feature','social','hero','feature'}]+[m['source_url'] for m in a['media'] if m.get('role')=='photo']
    image=images[0] if images else ORIGIN+'/assets/site-20261129/share/news-1200x630.png'
    for key,value in {'og:title':a.get('social_headline') or a['headline'],'og:description':a['dek'],'og:type':'article','og:url':url,'og:site_name':'Florida Signal','og:image':image,'article:published_time':a['published_at'],'article:modified_time':a['modified_at']}.items():
        s.head.append(s.new_tag('meta',attrs={'property':key,'content':value}))
    for key,value in {'twitter:card':'summary_large_image','twitter:title':a.get('social_headline') or a['headline'],'twitter:description':a['dek'],'twitter:image':image}.items():
        s.head.append(s.new_tag('meta',attrs={'name':key,'content':value}))
    authors=[{'@type':'Organization' if x.get('author_type')=='desk' else 'Person','name':x['display_byline']} for x in a['authors']]
    schema={'@context':'https://schema.org','@type':'NewsArticle','headline':a['headline'],'description':a['dek'],
            'url':url,'mainEntityOfPage':url,'datePublished':a['published_at'],'dateModified':a['modified_at'],
            'author':authors,'publisher':{'@type':'Organization','name':'Florida Signal','url':ORIGIN,
            'logo':{'@type':'ImageObject','url':ORIGIN+'/assets/site-20261129/fs-lockup-compact-transparent-2510.png'}},
            'articleSection':a.get('topic_display',{}).get('label',a['stage_label'].replace('_',' ')),
            'citation':[x['url'] for x in a['source_refs']]}
    if images: schema['image']=images  # No claim that the generic logo is an article photograph.
    script=s.new_tag('script',type='application/ld+json');script.string=json.dumps(schema,ensure_ascii=False).replace('<','\\u003c');s.head.append(script)

def card(a, featured=False):
    media=next((m for m in a['media'] if m.get('role')=='web_feature'),None)
    image=('<a href="'+E(a['canonical_path'],quote=True)+'"><img loading="lazy" src="'+E(asset_url(media['source_url']),quote=True)+'" alt="'+E(media['alt'],quote=True)+'"></a>') if media and featured else ''
    photo=next((m for m in a['media'] if m.get('role')=='photo'),None) if featured else None
    if photo:image='<a class="home-news-photo-link" href="'+E(a['canonical_path'],quote=True)+'">'+photo_figure(photo,home=True)+'</a>'
    return '<article class="'+('home-news-feature'+(' has-photo' if photo else '') if featured else 'home-news-row')+'">'+image+'<p class="eyebrow">'+labels(a)+'</p><h3><a href="'+E(a['canonical_path'],quote=True)+'">'+E(title(a))+'</a></h3>'+('<p>'+E(a['dek'])+'</p>' if featured else '')+'<p class="meta">'+stamp(a['published_at'])+'</p></article>'

def article_page(template,a,rows):
    s=BeautifulSoup(template,'html.parser');metadata(s,a)
    for ribbon in s.select('[data-current-now]'): ribbon.decompose()
    main=s.select_one('main'); main.clear();main['class']='editorial-reading'
    byline=' · '.join(E(x['display_byline']) for x in a['authors'])
    related=sorted((x for x in rows if x['article_id']!=a['article_id']),key=lambda x:
        len({t['term_id'] for t in x['taxonomy']}&{t['term_id'] for t in a['taxonomy']}),reverse=True)[:3]
    source_links=''.join('<li><a href="'+E(x['url'],quote=True)+'" target="_blank" rel="noopener">'+E(x['label'])+' ↗</a></li>' for x in a['source_refs'])
    tool_links=''.join('<p><a href="'+E(x['url'],quote=True)+'">'+E(x['label'])+' →</a></p>' for x in a['related_tools'])
    updated=' · Updated '+stamp(a['modified_at'],exact=True) if a['modified_at']!=a['published_at'] else ''
    content='<article data-article-id="'+E(a['article_id'],quote=True)+'" data-revision-id="'+E(a['revision_id'],quote=True)+'" data-content-hash="'+a['content_hash']+'" data-public-context-hash="'+a['public_context_hash']+'"><p class="eyebrow">'+labels(a)+'</p><h1>'+E(a['headline'])+'</h1><p class="dek">'+E(a['dek'])+'</p><p class="meta">'+byline+'<br>Published '+stamp(a['published_at'],exact=True)+updated+'</p>'
    media=next((m for m in a['media'] if m.get('role')=='web_feature'),None)
    photos=[m for m in a['media'] if m.get('role')=='photo']
    for i,b in enumerate(a['body_blocks']):
        content+=block(b)
        if i==0:content+=''.join(photo_figure(m) for m in photos)
    if media: content+='<figure class="article-data-graphic"><img src="'+E(asset_url(media['source_url']),quote=True)+'" alt="'+E(media['alt'],quote=True)+'">'+('<figcaption>'+E(media['caption'])+'</figcaption>' if media.get('caption') else '')+'</figure>'
    content+='<section class="source-trail"><h2>The source documents.</h2><ul>'+source_links+'</ul>'+tool_links+'</section>'
    content+='<p class="small editorial-disclosure">'+E(a['disclosure_policy']['approved_text'])+'</p><section class="article-signup"><p class="eyebrow">'+E(FREE_WEEKLY_DISPLAY_NAME)+'</p><h2>Keep the bigger picture.</h2><p>Our free weekly briefing. No member account required.</p><button class="button primary" data-signup="The Florida Lede">Get the free newsletter →</button></section>'
    if related: content+='<section class="related-stories"><h2>Related intelligence.</h2><ul>'+''.join('<li><a href="'+E(x['canonical_path'],quote=True)+'">'+E(title(x))+'</a></li>' for x in related)+'</ul></section>'
    content+='</article>';main.append(fragment(content));return str(s)

def feed_files(rows,now):
    sitemap=X.Element('{'+SM+'}urlset');news=X.Element('{'+SM+'}urlset')
    rss=X.Element('rss',version='2.0');channel=X.SubElement(rss,'channel')
    for k,v in {'title':'Florida Signal','link':ORIGIN+'/news/','description':'Development intelligence from Broward County.','language':'en-us'}.items():X.SubElement(channel,k).text=v
    fresh=[a for a in rows if now-timedelta(days=2)<=W.instant(a['published_at'])<=now]
    if len(fresh)>1000: raise ValueError('Split the news sitemap before exceeding 1,000 articles')
    for a in rows:
        url=ORIGIN+a['canonical_path'];node=X.SubElement(sitemap,'{'+SM+'}url')
        X.SubElement(node,'{'+SM+'}loc').text=url;X.SubElement(node,'{'+SM+'}lastmod').text=a['modified_at']
        if a in fresh:
            node=X.SubElement(news,'{'+SM+'}url');X.SubElement(node,'{'+SM+'}loc').text=url
            n=X.SubElement(node,'{'+NEWS+'}news');p=X.SubElement(n,'{'+NEWS+'}publication')
            X.SubElement(p,'{'+NEWS+'}name').text='Florida Signal';X.SubElement(p,'{'+NEWS+'}language').text='en'
            X.SubElement(n,'{'+NEWS+'}publication_date').text=a['published_at'];X.SubElement(n,'{'+NEWS+'}title').text=a['headline']
    for a in rows[:50]:
        item=X.SubElement(channel,'item');url=ORIGIN+a['canonical_path']
        for k,v in {'title':a['headline'],'link':url,'description':a['dek'],'pubDate':format_datetime(W.instant(a['published_at']))}.items():X.SubElement(item,k).text=v
        X.SubElement(item,'guid',isPermaLink='true').text=url
    return {'article-sitemap.xml':X.tostring(sitemap,encoding='utf-8',xml_declaration=True),
            'news-sitemap.xml':X.tostring(news,encoding='utf-8',xml_declaration=True),
            'rss.xml':X.tostring(rss,encoding='utf-8',xml_declaration=True)}

def assert_public_shell(shell,*,member_login_active=False):
    forbidden={'__editorial_review__','cms','ops','tools','tests','.github','private-review','members','member-ops','publication-client'}
    if not member_login_active:forbidden.add('my-signal')
    for p in shell.rglob('*'):
        rel=p.relative_to(shell)
        if p.is_symlink() or any(part in forbidden or part.startswith('.env') for part in rel.parts):
            raise ValueError('Private/source material in public shell: '+str(rel))
        if p.is_file() and (p.suffix in {'.py','.cjs','.md','.sqlite','.jsonl','.sql','.sh','.zip','.patch'} or 'review' in p.name.lower()):
            raise ValueError('Non-public file in public shell: '+str(rel))
        if p.is_file() and p.suffix=='.html':
            s=BeautifulSoup(p.read_text(),'html.parser')
            selector='[href^="/__editorial_review__"]'+('' if member_login_active else ',[href^="/my-signal"],[src*="my-signal"]')
            if s.select(selector):
                raise ValueError('Inactive/private feature in public shell: '+str(rel))

def build_site(store, shell, destination, *, featured_article_id=None, asset_files=None,member_login_active=False):
    shell=Path(shell);destination=Path(destination);assert_public_shell(shell,member_login_active=member_login_active)
    if shell.resolve()==destination.resolve() or shell.resolve() in destination.resolve().parents:
        raise ValueError('Destination must be outside the shell')
    destination.parent.mkdir(parents=True,exist_ok=True)
    with (destination.parent/(destination.name+'.build-lock')).open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        manifest=store.public_set();rows=manifest['articles'];now=store.now()
        ids={a['article_id'] for a in rows}
        if featured_article_id is not None and featured_article_id not in ids:raise ValueError('Feature must be a current published article')
        if featured_article_id:rows=sorted(rows,key=lambda a:a['article_id']!=featured_article_id)
        with tempfile.TemporaryDirectory(dir=destination.parent,prefix='.public-build-') as tmp:
            stage=Path(tmp)/'site';shutil.copytree(shell,stage)
            for a in rows:
                for m in a['media']:
                    if m.get('role') not in {'web_feature','photo'}:continue
                    file=Path((asset_files or {}).get(m['sha256'],'/nonexistent-publication-asset'))
                    if not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest()!=m['sha256']:
                        raise ValueError('Approved media bytes are missing or changed')
                    dest=stage/'assets/editorial'/media_file(m);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(file,dest)
            # A previous shell must never retain a withdrawn article or feed.
            newsdir=stage/'news'
            for p in list(newsdir.iterdir()) if newsdir.exists() else []:
                if p.is_dir():shutil.rmtree(p)
            template=(stage/'news/index.html').read_text()
            for a in rows:
                path=stage/a['canonical_path'].strip('/')/'index.html';path.parent.mkdir(parents=True,exist_ok=True)
                rendered=article_page(template,a,rows)
                if member_login_active:
                    doc=BeautifulSoup(rendered,'html.parser');meta=doc.select_one('article p.meta')
                    if meta:meta.insert_after(fragment('<p class="article-save"><a href="/my-signal/?save='+a['article_id']+'">Save to My Signal</a></p>'))
                    rendered=str(doc)
                path.write_text(rendered)
            home=BeautifulSoup((stage/'index.html').read_text(),'html.parser')
            slot=home.select_one('[data-approved-home-news]')
            if slot is None:raise ValueError('Homepage lacks the approved article slot')
            slot.clear()
            if rows:slot.append(fragment('<div class="home-news-grid">'+card(rows[0],True)+'<div>'+''.join(card(a) for a in rows[1:4])+'</div></div>'))
            else:slot.append(fragment('<p class="home-news-empty">Our first articles are in editorial review. <a href="/newsletters/">Get '+E(FREE_WEEKLY_DISPLAY_NAME)+' for updates →</a></p>'))
            headlines=home.select_one('[data-ribbon-lane="headlines"] .ribbon-stage')
            if headlines:
                for item in headlines.select('[data-ribbon-item]'):item.decompose()
                for i,a in enumerate(rows[:5]):headlines.insert(i,fragment('<div class="ribbon-item" data-ribbon-item'+(' hidden' if i else '')+'><a class="ribbon-title" href="'+a['canonical_path']+'">'+E(title(a))+'</a><p class="ribbon-meta">'+stamp(a['published_at'])+'</p></div>'))
                empty=headlines.select_one('[data-ribbon-empty]')
                if empty and rows:empty['hidden']=''
            (stage/'index.html').write_text(str(home))
            index=BeautifulSoup(template,'html.parser');main=index.select_one('main');main.clear()
            main.append(fragment('<section class="page-intro"><p class="eyebrow">News & intelligence</p><h1>The record.<br>The bigger picture.</h1><p class="dek">Reporting on the places, projects and decisions shaping Broward County.</p><a href="/rss.xml">Follow our RSS feed →</a></section><section class="story-list">'+(''.join(card(a) for a in manifest['articles']) if rows else '<p>Our first articles are in editorial review.</p>')+'</section>'))
            (stage/'news/index.html').write_text(str(index))
            for name,data in feed_files(manifest['articles'],now).items():(stage/name).write_bytes(data)
            sitemap=stage/'sitemap.xml'
            base=X.parse(sitemap).getroot() if sitemap.exists() else X.Element('{'+SM+'}urlset')
            for node in list(base):
                loc=node.find('{'+SM+'}loc')
                if loc is not None and re.match(re.escape(ORIGIN)+r'/news/fsa_',loc.text or ''):base.remove(node)
            for a in manifest['articles']:
                node=X.SubElement(base,'{'+SM+'}url');X.SubElement(node,'{'+SM+'}loc').text=ORIGIN+a['canonical_path'];X.SubElement(node,'{'+SM+'}lastmod').text=a['modified_at']
            sitemap.write_bytes(X.tostring(base,encoding='utf-8',xml_declaration=True))
            robots=stage/'robots.txt';text=robots.read_text() if robots.exists() else 'User-agent: *\nAllow: /\n'
            for name in ['sitemap.xml','news-sitemap.xml']:
                line='Sitemap: '+ORIGIN+'/'+name
                if line not in text:text+='\n'+line+'\n'
            robots.write_text(text)
            public_manifest={k:v for k,v in manifest.items() if k!='generation'}
            (stage/'publication.json').write_bytes(W.canonical(public_manifest))
            # A hold/revocation/withdrawal arriving during the build invalidates it.
            current=store.public_set()
            if current['generation']!=manifest['generation'] or current['manifest_hash']!=manifest['manifest_hash']:
                raise ValueError('Editorial state changed during build; rebuild before release')
            # Destination is a new immutable artifact, never an active production directory.
            if destination.exists():raise ValueError('Use a new release artifact directory')
            stage.rename(destination)
        return dict(generation=manifest['generation'],manifest_hash=manifest['manifest_hash'],articles=len(rows),destination=str(destination))

def verify_release(store, artifact):
    """Required immediately before promotion; never promotes old journal state."""
    saved=json.loads((Path(artifact)/'publication.json').read_text());current=store.public_set()
    return saved=={k:v for k,v in current.items() if k!='generation'}
