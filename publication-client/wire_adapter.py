"""Isolated adapter for Claude's v1 wire envelope. No network or owning-system writes.

The ledger must come from an authenticated server-owned append-only store. This
module is not an editor authentication endpoint. The context-binding proposal
must be agreed with Claude before integration into either owning system.
"""
from copy import deepcopy
from hashlib import sha256
from datetime import datetime,timezone
from urllib.parse import urlsplit
import json,re

CONTENT_FIELDS=('headline','dek','body_blocks','source_refs','related_tools','stage_label',
 'taxonomy_ids','category_ids','entity_refs','meeting_refs','authors','cta_newsletter_ids',
 'media','disclosure_policy_id')
# Only variants with an implemented static renderer can enter a publication.
BLOCKS={'paragraph','heading','list','quote','callout','record_trail'}
NEWSLETTERS={'florida-lede','condo-watch','development-watch'}

def canonical(value):
    # Exact producer v1 behavior: do not silently add Unicode normalization.
    return json.dumps(value,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode('utf-8')

def digest(value):return sha256(canonical(value)).hexdigest()

def require_portable_context(value):
    if isinstance(value,float):raise ValueError('Context cannot contain floats')
    if isinstance(value,int) and not isinstance(value,bool) and abs(value)>9007199254740991:
        raise ValueError('Context integer exceeds portable JSON range')
    if isinstance(value,dict):
        for k,v in value.items():
            if not isinstance(k,str) or not k.isascii():raise ValueError('Context keys must be schema ASCII')
            require_portable_context(v)
    elif isinstance(value,(list,tuple)):
        for v in value:require_portable_context(v)

def content_hash(article):return digest({k:article[k] for k in CONTENT_FIELDS})

def instant(value):
    d=datetime.fromisoformat(value.replace('Z','+00:00'))
    if d.utcoffset() is None:raise ValueError('Timestamp requires an offset')
    return d.astimezone(timezone.utc)

def safe_url(value):
    try:
        p=urlsplit(value)
        return (p.scheme=='https' and bool(p.hostname) and not p.username and not p.password
                and not any(ord(c)<32 for c in value))
    except (ValueError,TypeError):return False

def permanent_path(article):
    if not re.fullmatch('fsa_[0-9A-HJKMNP-TV-Z]{26}',article['article_id']):raise ValueError('Invalid article ID')
    # ID-only paths avoid unsupported arbitrary 301s on the existing static host.
    return '/news/'+article['article_id']+'/'

def public_context(article,taxonomy,entities):
    """Pin all displayed meaning outside the producer v1 content hash.

    This is a separate proposed approval binding. It never rewrites the producer
    record or pretends its v1 hash covered the registry or event_at.
    """
    terms={t['term_id']:t for t in taxonomy['terms']}
    selected=set(article['taxonomy_ids']+article['category_ids'])
    for tid in tuple(selected):
        seen={tid};parent=terms[tid].get('parent_term_id')
        while parent:
            if parent in seen:raise ValueError('Taxonomy cycle')
            seen.add(parent);selected.add(parent);parent=terms[parent].get('parent_term_id')
    term_fields=('term_id','kind','slug','label','parent_term_id','coverage','status')
    entity_map={e['entity_id']:e for e in entities['entities']}
    eids={r['entity_id'] for r in article['entity_refs']}
    # Only current public display fields. Native source IDs are already pinned
    # in source_refs; aliases and undisplayed provider crosswalks stay private.
    entity_fields=('entity_id','type','record_kind','label')
    rels=[deepcopy(r) for r in entities['relationships']
          if r.get('public') is True and r['subject'] in eids and r['object'] in eids]
    policy=next(p for p in taxonomy['disclosure_policies'] if p['policy_id']==article['disclosure_policy_id'])
    context={'binding_version':'public-context/1','article_id':article['article_id'],
      'canonical_path':permanent_path(article),'event_at':article.get('event_at'),
      'event_time_precision':article.get('event_time_precision'),
      'scheduled_publish_at':article.get('scheduled_at'),
      'terms':[{k:terms[tid].get(k) for k in term_fields} for tid in sorted(selected)],
      'entities':[{k:entity_map[eid].get(k) for k in entity_fields} for eid in sorted(eids)],
      'relationships':sorted(rels,key=lambda r:canonical(r)),
      'disclosure_policy':deepcopy(policy)}
    require_portable_context(context)
    return context

class Ledger:
    """Immutable view of trusted server events, never a field in an article POST.

    Append to the owning event store only after authentication, authorization,
    concurrency/version checks and durable persistence. This offline interface
    deliberately exposes no public append endpoint or credential creation.
    """
    def __init__(self,events,*,trusted_actors):
        self._events=tuple(deepcopy(events));self._actors=frozenset(trusted_actors)
        ids=[e['event_id'] for e in self._events]
        if len(ids)!=len(set(ids)):raise ValueError('Duplicate event IDs')
        if any(e.get('actor_id') not in self._actors for e in self._events):raise ValueError('Untrusted editorial actor')
        for e in self._events:
            instant(e['at'])
            if e['type'] not in {'approve','revoke','hold','release_hold','withdraw'}:raise ValueError('Unknown event')

    @property
    def events(self):return deepcopy(self._events)

    def blocked(self,subjects,now):
        holds={};withdrawn=set()
        for e in self._events:
            if instant(e['at'])>now:continue
            if e['type']=='hold':holds[e['hold_id']]=set(e['subject_ids'])
            elif e['type']=='release_hold':holds.pop(e['hold_id'],None)
            elif e['type']=='withdraw':withdrawn.update(e['subject_ids'])
        return bool(set(subjects)&(withdrawn|set().union(*holds.values())))

    def approval(self,article,context_hash,scope,now,*,binding_version='public-context/1',required_approval_id=None):
        revocations={e['approval_id'] for e in self._events if e['type']=='revoke' and instant(e['at'])<=now}
        for e in reversed(self._events):
            if e['type']!='approve' or instant(e['at'])>now or e['approval_id'] in revocations:continue
            if required_approval_id is not None and e['approval_id']!=required_approval_id:continue
            if (e.get('subject_type')=='article' and e.get('subject_id')==article['article_id']
              and e.get('revision_id')==article['revision_id'] and e.get('content_hash')==article['content_hash']
              and e.get('binding_version','public-context/1')==binding_version
              and e.get('public_context_hash')==context_hash and scope in e.get('scopes',[])):
                return e['approval_id']
        return None

def project(article,taxonomy,entities,ledger,now,*,scope='web',allow_fixture=False,
            binding_version='public-context/1',presentation=None,required_approval_id=None):
    """Return a bounded public projection, or None. Default excludes all fixtures."""
    try:
        a=article
        if a.get('fixture') and not allow_fixture:return None
        if a['schema_version']!='florida-signal-article/1.0':return None
        if a['workflow_state']!='published' or a['visibility']!='public':return None
        if any(a.get(k) for k in ('internal_preview','excluded','unresolved_issues')):return None
        if any(not h.get('released_at') or instant(h['released_at'])>now for h in a['holds']):return None
        pub,mod=instant(a['published_at']),instant(a['modified_at'])
        if pub>now or mod<pub or mod>now:return None
        if a.get('scheduled_at') and instant(a['scheduled_at'])>now:return None
        if a.get('canonical_path')!=permanent_path(a):return None
        if not a['headline'].strip() or not a['body_blocks'] or not a['authors']:return None
        if any(b.get('type') not in BLOCKS for b in a['body_blocks']):return None
        if any(not author.get('display_byline') or not author.get('author_id') for author in a['authors']):return None
        if not a['source_refs'] or any(not safe_url(s.get('url')) for s in a['source_refs']):return None
        # Agreed legacy v1 citations have label + URL only, and still require
        # exact editorial approval. Never override an explicit restriction.
        # Image/reproduction rights remain independently required below.
        if any('publication_use' in s and s['publication_use']!='cleared' for s in a['source_refs']):return None
        if any(not safe_url(t.get('url')) for t in a['related_tools']):return None
        if 'florida-lede' not in a['cta_newsletter_ids'] or not set(a['cta_newsletter_ids'])<=NEWSLETTERS:return None
        if content_hash(a)!=a['content_hash']:return None
        if binding_version=='public-context/1':context=public_context(a,taxonomy,entities)
        elif binding_version=='public-context/2':
            from presentation import public_context_v2
            context=public_context_v2(a,taxonomy,entities,presentation)
        else:return None
        subjects={a['article_id'],*a['intelligence_item_ids'],*(r['entity_id'] for r in a['entity_refs'])}
        if ledger.blocked(subjects,now):return None
        if not ledger.approval(a,digest(context),'web',now,binding_version=binding_version,required_approval_id=required_approval_id):return None
        if scope!='web' and not ledger.approval(a,digest(context),scope,now,binding_version=binding_version):return None
        media=[]
        for m in a['media']:
            if m.get('renders') is False:continue
            if m.get('rights_status')!='cleared' or not m.get('rights_evidence') or not m.get('alt'):return None
            if not safe_url(m.get('source_url')):return None
            # Rights evidence may include private file paths/review notes. It is
            # approval-bound above, but never part of the public response.
            media.append({k:deepcopy(m[k]) for k in ('role','source_url','alt','caption','credit','width','height','sha256','mime_type') if k in m})
        result={**{k:deepcopy(a[k]) for k in ('article_id','revision_id','content_hash','headline','dek','body_blocks',
          'source_refs','related_tools','stage_label','authors','cta_newsletter_ids','published_at','modified_at')},
          'canonical_path':context['canonical_path'],'event_at':a.get('event_at'),
          'taxonomy':context['terms'],'entities':context['entities'],'relationships':context['relationships'],
          'media':media,'public_context_hash':digest(context),
          'disclosure_policy':{k:context['disclosure_policy'][k] for k in ('policy_id','approved_text')}}
        result['binding_version']=binding_version
        if binding_version=='public-context/2':
            from presentation import display_projection
            result.update(display_projection(context))
        return result
    except (KeyError,ValueError,TypeError,AttributeError,StopIteration):return None

def publication_set(articles,taxonomy,entities,ledger,now,*,allow_fixture=False,
                    binding_version='public-context/1',presentation_rows=()):
    ids=[a.get('article_id') for a in articles]
    if len(ids)!=len(set(ids)):raise ValueError('Duplicate article identities')
    from presentation import PresentationIndex
    index=PresentationIndex(presentation_rows)
    rows=[project(a,taxonomy,entities,ledger,now,allow_fixture=allow_fixture,
                  binding_version=binding_version,presentation=index.get(a)) for a in articles]
    return sorted((r for r in rows if r),key=lambda r:(instant(r['published_at']),r['article_id']),reverse=True)

def validate_live_article(projection,observation,*,origin='https://thefloridasignal.com'):
    """Validate a server-observed response. No HTTP requests or client trust here."""
    expected=origin+projection['canonical_path']
    return (observation.get('status')==200 and observation.get('url')==expected
      and observation.get('canonical')==expected and not observation.get('redirects')
      and not observation.get('login_form') and observation.get('indexable') is True
      and observation.get('article_id')==projection['article_id']
      and observation.get('revision_id')==projection['revision_id']
      and observation.get('content_hash')==projection['content_hash']
      and observation.get('public_context_hash')==projection['public_context_hash']
      and observation.get('headline')==projection['headline'] and observation.get('real_article_body') is True)

def edition_ready(edition,projections,observations,*,edition_approval_valid,ledger=None,now=None,omitted_ids=()):
    """Every significant included item needs a current public article. No fallback.

    An omission counts only when the item is absent from the rebuilt edition.
    The caller validates edition approval against its immutable manifest hash.
    """
    if not edition_approval_valid or ledger is None or now is None:return False
    if any(not item.get('subject_ids') or ledger.blocked(item['subject_ids'],now) for item in edition['items']):return False
    included={i['article_id'] for i in edition['items'] if i.get('significant')}
    if included&set(omitted_ids):return False
    mapped={p['article_id']:p for p in projections}
    return all(aid in mapped and validate_live_article(mapped[aid],observations.get(aid,{})) for aid in included)
