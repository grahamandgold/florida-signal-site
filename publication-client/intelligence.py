"""Public, revision-bound excerpts only. Subscriber material never enters HTML."""
from html import escape
from markets import home_market

REPORTS = [
    ('new-plans', 'New plans', 'sw-29', 'Pre-Application Watch',
     'One lot sold. A plan for 38 townhouses spans two.',
     'Nine days after the deed was recorded, a planning request included the lot next door. Each Monday, see who owns the land and what applicants want to build.',
     '38 townhouses proposed', 'Nov. 13 request'),
    ('finance', 'Financing', 'sw-29', 'Pre-Application Watch',
     'A $783,750 mortgage recorded with the deed.',
     'Both records were filed on Nov. 4 for 1769 SW 29th Ave. The Monday report connects selected plans with owners and recorded financing when the records match.',
     '1769 SW 29th Ave.', 'Nov. 4 records'),
    ('repairs', 'Condo repairs', 'north-ocean', 'Condo Watch',
     'A $1.1 million repair filing at an oceanfront condo.',
     'A contractor applied to repair structural soffits at The Vue. Condo Watch tracks selected repair applications and notices of commencement, building by building.',
     '2001 N. Ocean Blvd.', 'Nov. 24 application'),
]

LOCK = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="10" width="16" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v3"/></svg>'


def previews(public, coverage, places):
    market = home_market(coverage)
    if market['market'] != 'broward':
        return ''
    # A correction or withdrawal suppresses its sample, even on a partial feed.
    tabs, panels = [], []
    for key, label, slug, product, title, body, fact, date in REPORTS:
        match = next(((k,v) for k,v in places.items() if v and v['src'].endswith('/'+slug+'.jpg')),None)
        if not match:
            continue
        article_id, view = match
        href = escape(public[article_id]['canonical_path'])
        action, dest = ('See Condo Watch','/newsletters/condo-watch/') if key == 'repairs' else ('See plans &amp; pricing','/newsletters/#preapp-title')
        tabs.append(f'<button type="button" role="tab" id="it-{key}" aria-controls="ip-{key}" aria-selected="false" tabindex="{0 if not tabs else -1}">{label}</button>')
        panels.append(f'''<div class="ip-panel" id="ip-{key}" role="tabpanel" aria-labelledby="it-{key}" hidden>
        <div class="ip-pitch"><span>Fort Lauderdale · Sample from November 2026</span>
        <h2>{title}</h2><p>{body}</p>
        <div class="ip-links"><a class="ip-action" href="{dest}">{action} →</a><a href="{href}">Read the free story</a></div></div>
        <div class="ip-report"><div><strong>{product}</strong><span>Report preview</span></div>
        <div class="ip-view"><img src="{view['src']}" alt="{view['alt']}" loading="lazy"><small>{view['credit']}</small></div>
        <div><b>{fact}</b><span>{date}</span></div>
        <div class="ip-mask"><span>{LOCK}Full report for subscribers</span></div></div></div>''')
    if not tabs:
        return ''
    return f'''<section id="intelligence" aria-label="Subscriber intelligence">
    <div class="ip-container"><div class="ip-tools fs-frame">
    <div class="ip-brand">
    <svg viewBox="0 0 32 32" width="32" height="32" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
      <path d="M2 21.5 16 29l14-7.5" opacity=".6"/><path d="M2 16 16 23.5 30 16"/>
      <path d="M2 10.5 16 3l14 7.5L16 18z" fill="currentColor" fill-opacity=".18"/>
      <path d="m9 6.75 14 7.5m-13.5.25 7-3.75" stroke-width="1.25"/>
    </svg>
    <div><strong>Intelligence</strong><small>{escape(market["name"])}</small></div></div>
    <div class="ip-tabs" role="tablist" aria-label="Report samples">{''.join(tabs)}</div>
    <button type="button" class="ip-action" id="ip-toggle" aria-expanded="false" aria-controls="ip-content">Preview reports</button></div></div>
    <div id="ip-content" class="fs-frame" hidden>{''.join(panels)}</div></section>'''
