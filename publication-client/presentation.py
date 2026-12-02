"""Approved presentation sidecar contract; no source or publication writes."""
from copy import deepcopy
import wire_adapter as W

SCHEMA = 'florida-signal-presentation/1.0'
FIELDS = ('display_headline','social_headline','topic_display_term_id','geography_display')
TERM_FIELDS = ('display_label','boundary_basis','display_eligible')
KINDS = {'neighborhood','district','redevelopment-area','corridor','facility','area','municipality','county'}
SCOPES = {'site','area','citywide','countywide','unincorporated'}
BASES = {'official_neighborhood_boundary','official_planning_district','community_redevelopment_area',
         'address_street','facility','document_scope','jurisdiction'}

def text(value, limit):
    return isinstance(value,str) and bool(value.strip()) and len(value)<=limit and not any(ord(c)<32 for c in value)

def evidence_strings(value):
    if isinstance(value,dict):
        if not value:raise ValueError('Empty evidence')
        for key,child in value.items():
            if not isinstance(key,str) or not key.isascii():raise ValueError('Evidence keys')
            evidence_strings(child)
    elif isinstance(value,list):
        if not value:raise ValueError('Empty evidence')
        for child in value:evidence_strings(child)
    elif not text(value,4000):raise ValueError('Evidence must contain nonempty strings, never coordinates/numbers')

class PresentationIndex:
    def __init__(self,rows):
        self._rows={}
        for row in rows:
            if not isinstance(row,dict):raise ValueError('Invalid sidecar row')
            key=(row.get('article_id'),row.get('revision_id'))
            if not all(isinstance(k,str) and k for k in key):raise ValueError('Missing sidecar identity')
            if key in self._rows:raise ValueError('Duplicate presentation identity')
            self._rows[key]=deepcopy(row)

    def get(self,article):return deepcopy(self._rows.get((article['article_id'],article['revision_id'])))

def validate(article,row,taxonomy):
    if not isinstance(row,dict) or row.get('schema_version')!=SCHEMA:raise ValueError('Presentation schema')
    for key in ('article_id','revision_id','content_hash'):
        if row.get(key)!=article[key]:raise ValueError('Presentation identity mismatch')
    if W.content_hash(article)!=article['content_hash']:raise ValueError('Content hash mismatch')
    if not text(row.get('display_headline'),90) or len(row['display_headline'].split())>14:raise ValueError('Display headline')
    if row.get('social_headline') is not None and not text(row['social_headline'],140):raise ValueError('Social headline')
    terms={t['term_id']:t for t in taxonomy['terms']}
    tid=row.get('topic_display_term_id');topic=terms.get(tid)
    if tid not in set(article['category_ids']+article['taxonomy_ids']) or not topic or topic['kind']!='topic':raise ValueError('Topic identity')
    geo=row.get('geography_display')
    if not isinstance(geo,dict):raise ValueError('Geography shape')
    term=terms.get(geo.get('term_id'))
    if not term or term['term_id'] not in article['taxonomy_ids']:raise ValueError('Geography not selected in content')
    if geo.get('kind') not in KINDS or geo['kind']!=term['kind']:raise ValueError('Geography kind')
    if geo.get('scope') not in SCOPES:raise ValueError('Geography scope')
    if term.get('display_eligible') is not True or term.get('boundary_basis') not in BASES:raise ValueError('Ineligible geography')
    if geo['kind']=='neighborhood' and term['boundary_basis']!='official_neighborhood_boundary':raise ValueError('No official neighborhood boundary')
    if geo.get('display_label')!=term.get('display_label') or geo.get('boundary_basis')!=term['boundary_basis']:raise ValueError('Unpinned geography label/basis')
    if not text(geo.get('display_label'),120) or not text(geo.get('full_label'),240):raise ValueError('Geography label')
    evidence=geo.get('evidence')
    if not isinstance(evidence,list) or not 1<=len(evidence)<=40:raise ValueError('Missing geography evidence')
    evidence_strings(evidence)
    for item in evidence:
        if isinstance(item,dict) and 'checked_at' in item:W.instant(item['checked_at'])
    W.require_portable_context({k:row[k] for k in FIELDS})

def public_context_v2(article,taxonomy,entities,row):
    validate(article,row,taxonomy)
    context=deepcopy(W.public_context(article,taxonomy,entities))
    context['binding_version']='public-context/2'
    terms={t['term_id']:t for t in taxonomy['terms']}
    for term in context['terms']:
        term.update({key:terms[term['term_id']].get(key) for key in TERM_FIELDS})
    context['presentation_of']={key:article[key] for key in ('article_id','revision_id','content_hash')}
    context['presentation']={key:deepcopy(row[key]) for key in FIELDS}
    W.require_portable_context(context)
    return context

def display_projection(context):
    p=context['presentation'];terms={t['term_id']:t for t in context['terms']};topic=terms[p['topic_display_term_id']]
    return {'display_headline':p['display_headline'],'social_headline':p['social_headline'],
            'topic_display':{'term_id':topic['term_id'],'label':topic.get('display_label') or topic['label']},
            'geography_display':{k:deepcopy(p['geography_display'][k]) for k in ('term_id','display_label','full_label','kind','scope')}}
