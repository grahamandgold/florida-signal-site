"""Release geography. A town label or a filed story never activates a service."""
from pathlib import Path
import json
import re

REGISTRY = Path(__file__).with_name('markets.json')
SLUG = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*')


def load(path=REGISTRY):
    data = json.loads(path.read_text())
    rows = data['markets']
    order = [m['market'] for m in rows]
    if order != data['release_order'] or len(set(order)) != len(rows):
        raise ValueError('Market order or identity mismatch')
    seen_ids, counties = set(), set()
    held = False
    for m in rows:
        if type(m['public']) is not bool or (held and m['public']):
            raise ValueError('Markets must open in release order')
        held |= not m['public']
        if not SLUG.fullmatch(m['market']) or not SLUG.fullmatch(m['county']) or m['county'] in counties:
            raise ValueError('Invalid or duplicate market geography')
        counties.add(m['county'])
        if not re.fullmatch('12[0-9]{3}', m['geoid']) or m['geoid'] in seen_ids:
            raise ValueError('Invalid county GEOID')
        seen_ids.add(m['geoid'])
        cities = set()
        for city in m['cities']:
            if (city['slug'] in cities or not SLUG.fullmatch(city['slug'])
                    or city['geoid'] in seen_ids or not re.fullmatch('12[0-9]{5}', city['geoid'])
                    or not (24 < city['lat'] < 32 and -88 < city['lon'] < -79)):
                raise ValueError('Duplicate city or invalid place anchor')
            cities.add(city['slug'])
            seen_ids.add(city['geoid'])
        if not set(m['desks']) <= cities or (not m['public'] and m['desks']):
            raise ValueError('Desk outside public market')
        for slug, desk in m['desks'].items():
            if desk['route'] != '/' + slug + '/' or not all(
                    re.fullmatch(r'/([a-z0-9-]+/)+', route) and route.startswith(desk['route'])
                    for route in desk.values()):
                raise ValueError('Desk route outside city')
    home = next((m for m in rows if m['market'] == data['home_market'] and m['public']), None)
    if not home or not {'route', 'permits', 'research'} <= home['desks'].get(data['permit_city'], {}).keys():
        raise ValueError('Missing primary permit desk')
    return data


def home_market(data):
    return next(m for m in data['markets'] if m['market'] == data['home_market'])


def location(article, data):
    """Use signed terms. Districts, facilities and corridors are not municipalities."""
    terms = article.get('taxonomy') or []
    def slugs(kind):
        return {t['slug'] for t in terms if t['kind'] == kind}
    counties, cities = slugs('county'), slugs('municipality')
    geo = article.get('geography_display') or {}
    scopes = []
    public = {m['county']:m for m in data['markets'] if m['public']}
    if not counties <= public.keys():
        raise ValueError('Article county outside released coverage')
    if not counties:
        if cities:
            raise ValueError('Municipality needs a signed county')
        return []  # No location claim for untagged reporting.
    pending = set(cities)
    for county in sorted(counties):
        market = public[county]
        matched = [c for c in market['cities'] if c['slug'] in cities]
        for c in matched:
            scopes.append((market['market'], c['slug'], c['name']))
            pending.discard(c['slug'])
        if not matched:
            if geo.get('scope') == 'unincorporated':
                part, name = 'unincorporated', 'Unincorporated ' + market['name'].removesuffix(' County')
            elif geo.get('scope') == 'countywide':
                part, name = 'countywide', 'Countywide'
            elif geo.get('kind') == 'facility' and len(slugs('facility')) == 1:
                part = 'facility-' + next(iter(slugs('facility')))
                name = geo['display_label']
            else:
                part, name = 'regional', market['name'] + ' · Other locations'
            scopes.append((market['market'], part, name))
    if pending:
        raise ValueError('Story municipality does not match its signed county')
    return scopes


def place_label(article, data, override=None):
    """Qualify local tags with one verified municipality, never the default desk."""
    geo = article.get('geography_display') or {}
    label = override or geo.get('display_label') or ''
    if geo.get('kind') not in {'neighborhood', 'district', 'corridor', 'redevelopment-area', 'area'}:
        return label
    if geo.get('scope') in {'unincorporated', 'countywide'}:
        return label
    cities = {term['slug'] for term in article.get('taxonomy', []) if term['kind'] == 'municipality'}
    if len(cities) != 1:
        return label
    scopes = location(article, data)
    if len(scopes) != 1 or scopes[0][1] not in cities:
        return label
    city = scopes[0][2]
    if not label:
        return city
    if label.casefold() == city.casefold() or label.casefold().endswith(', ' + city.casefold()):
        return label
    return f'{label}, {city}'


def validate_routes(root, data):
    for market in data['markets']:
        for desk in market['desks'].values():
            for route in desk.values():
                if not (root / route.strip('/') / 'index.html').is_file():
                    raise ValueError('Missing public desk route ' + route)


def configure_map(soup, data):
    market = home_market(data)
    # Map navigation covers the whole county. Search stays with its actual provider.
    soup.select_one('#fs-town')['data-anchors'] = json.dumps([
        [c['name'], c['lat'], c['lon']] for c in market['cities']
    ], separators=(',', ':'))
    soup.select_one('#broward-map')['data-market'] = market['market']
    soup.select_one('#broward-map')['data-permit-city'] = data['permit_city']
    soup.select_one('.fs-atlas-head .fs-kicker').string = market['name']


def tag(node, scopes):
    if scopes:
        node['data-places'] = ' '.join(m + '/' + c for m,c,_ in scopes)
        node['data-market'] = ' '.join(sorted({m for m,_,_ in scopes}))


def news_filter(doc, articles, data):
    intro = doc.select_one('.page-intro')
    if intro:
        for br in intro.select('h1 br'):
            br.insert_after(' ')
        area = ' and '.join(m['name'] for m in data['markets'] if m['public'])
        intro.select_one('.dek').string = 'Follow development plans, sales and public decisions across ' + area + '.'
    listing = doc.select_one('main .story-list')
    if not listing:
        return
    by_url = {a['canonical_path']:a for a in articles}
    choices = {}
    for card in listing.select('article'):
        article = by_url[card.select_one('h3 a')['href']]
        scopes = location(article, data)
        tag(card, scopes)
        for market, place, label in scopes:
            choices.setdefault(market,{})[place] = label
    if sum(map(len,choices.values())) < 2:
        return
    bar = doc.new_tag('div', attrs={'class':'ed-places','hidden':''})
    field = doc.new_tag('label', attrs={'for':'ed-location'})
    field.string = 'Filter by place'
    select = doc.new_tag('select', id='ed-location')
    def option(parent, key, label):
        entry = doc.new_tag('option', value=key)
        entry.string = label
        parent.append(entry)
    option(select, '', 'All stories')
    for market in data['markets']:
        key = market['market']
        if key not in choices:
            continue
        group = doc.new_tag('optgroup', label=market['name'])
        if len(choices)>1:
            option(group, key, 'All of ' + market['name'])
        for slug,label in sorted(choices[key].items(), key=lambda x:x[1]):
            option(group, key+'/'+slug, label)
        select.append(group)
    bar.extend([field, select, doc.new_tag('span', role='status')])
    listing.insert_before(bar)



def desk_directory(data, locations):
    market = home_market(data)
    key = market['market']
    covered = {part for groups in locations for area,part,_ in groups if area == key}
    rows = []
    for city in market['cities']:
        code = city['slug']
        route = market['desks'].get(code, {}).get('route')
        stories = '/news/?place=' + key + '/' + code if code in covered else ''
        rows.append([code, city['name'], route or stories, bool(route)])
    return rows


def configure_directory(root, data, locations):
    # This script is also served by the local shell without a signed edition.
    # Embed the public rows at build time. No public request for future markets.
    script = root / 'app.js'
    marker = '/* signed city directory */ null'
    content = script.read_text()
    if content.count(marker) != 1:
        raise ValueError('Missing city directory slot')
    directory = desk_directory(data, locations)
    script.write_text(content.replace(marker, json.dumps(directory, separators=(',', ':'))))
