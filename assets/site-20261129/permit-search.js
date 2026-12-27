/* Address reading and permit search for the public site.
   To add a city: add it to SUPPORTED with its own ZIP codes and portal, and point
   its records at the same table. Nothing on the homepage or search page changes. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FloridaSignalSearch = api;
})(typeof window !== 'undefined' ? window : globalThis, function() {
  'use strict';
  const RECORDS = 'https://jrjewmzkyluxdywyusrw.supabase.co/rest/v1/permits';
  const PUBLIC_KEY = 'sb_publishable_dEyBjKE_vcTj3YYx4p6XvA_xnkVW3Wb'; // Publishable read key, never a service key.
  const SELECT = 'permit_number,address,permit_type,description,valuation,applied_date,issued_date,contractor_name,status';
  const PAGE = 24;
  const FIELDS = ['address','permit_number','contractor_name','description'];

  const SUPPORTED = [{
    slug: 'fort-lauderdale', name: 'Fort Lauderdale', aliases: ['ft lauderdale'],
    zips: ['33301','33304','33305','33306','33308','33309','33311','33312','33315','33316','33334'],
    portal: 'https://aca-prod.accela.com/FTL/Default.aspx'
  }];
  // Places a reader may name. A name here says nothing about coverage.
  const BROWARD = ['Coconut Creek','Cooper City','Coral Springs','Dania Beach','Davie','Deerfield Beach','Hallandale Beach','Hillsboro Beach','Hollywood','Lauderdale Lakes','Lauderdale-by-the-Sea','Lauderhill','Lazy Lake','Lighthouse Point','Margate','Miramar','North Lauderdale','Oakland Park','Parkland','Pembroke Park','Pembroke Pines','Plantation','Pompano Beach','Sea Ranch Lakes','Southwest Ranches','Sunrise','Tamarac','West Park','Weston','Wilton Manors'];
  const FLORIDA = ['Aventura','Boca Raton','Boynton Beach','Bradenton','Cape Coral','Clearwater','Coral Gables','Daytona Beach','Delray Beach','Doral','Fort Myers','Gainesville','Hialeah','Homestead','Jacksonville','Jupiter','Kissimmee','Lake Worth Beach','Lakeland','Melbourne','Miami','Miami Beach','Miami Gardens','Naples','North Miami','North Miami Beach','Ocala','Orlando','Palm Bay','Palm Beach','Palm Beach Gardens','Pensacola','Port St. Lucie','Riviera Beach','Royal Palm Beach','Sarasota','St. Petersburg','Sunny Isles Beach','Tallahassee','Tampa','Vero Beach','Wellington','West Palm Beach'];
  const placeKey = v => String(v || '').toLowerCase().replace(/[.'’]/g, '').replace(/-/g, ' ').replace(/\bft\b/g, 'fort').replace(/\bsaint\b/g, 'st').replace(/\s+/g, ' ').trim();
  const PLACES = new Map();
  for (const name of FLORIDA) PLACES.set(placeKey(name), { name, county: null });
  for (const name of BROWARD) PLACES.set(placeKey(name), { name, county: 'broward' });
  for (const city of SUPPORTED) for (const name of [city.name, ...city.aliases]) PLACES.set(placeKey(name), { name: city.name, supported: city });

  const SUFFIX = { street:'ST', st:'ST', str:'ST', avenue:'AVE', ave:'AVE', av:'AVE', boulevard:'BLVD', blvd:'BLVD', blv:'BLVD', highway:'HWY', hwy:'HWY', terrace:'TER', terr:'TER', ter:'TER', court:'CT', ct:'CT', place:'PL', pl:'PL', drive:'DR', dr:'DR', lane:'LN', ln:'LN', circle:'CIR', cir:'CIR', parkway:'PKWY', pkwy:'PKWY', road:'RD', rd:'RD', way:'WAY', isle:'ISLE', point:'PT', pt:'PT', causeway:'CSWY', cswy:'CSWY', square:'SQ', sq:'SQ', alley:'ALY', aly:'ALY' };
  // The city's own records are not uniform. Accept the spellings it has used for the same word.
  const STORED = { AVE:'AVE', BLVD:'BLVD?', TER:'TERR?', LN:'(LN|LANE)', RD:'RD' };
  const DIRECTION = { n:'N', north:'N', s:'S', south:'S', e:'E', east:'E', w:'W', west:'W', ne:'NE', northeast:'NE', nw:'NW', northwest:'NW', se:'SE', southeast:'SE', sw:'SW', southwest:'SW' };
  const END = '( |,|#|$)';
  const UNIT = /(?:#|\b(?:unit|apartment|apt|suite|ste|room|rm|penthouse|ph|no)\b\.?\s*#?)\s*([a-z0-9][a-z0-9-]*)/i;

  function clean(value) { return String(value || '').replace(/[()*%_\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120); }

  // Google Maps place links carry the address in the path.
  function fromLink(value) {
    const text = String(value || '').trim();
    if (!/^https?:\/\//i.test(text)) return text;
    const place = /\/maps\/(?:place|search)\/([^/@?]+)/i.exec(text);
    if (!place) return null;
    try { return decodeURIComponent(place[1].replace(/\+/g, ' ')); } catch (_) { return null; }
  }

  function trailingPlace(words) {
    for (let n = Math.min(4, words.length); n > 0; n--) {
      const place = PLACES.get(placeKey(words.slice(-n).join(' ')));
      if (place) return { place, size: n };
    }
    return null;
  }

  /* Turns what a reader typed or pasted into the parts the city stores.
     It never guesses a missing direction, street type or house number. */
  function parseAddress(input) {
    const source = fromLink(String(input || '').replace(/[\r\n\t]+/g, ', '));
    if (source === null) return { state: 'incomplete', reason: 'link' };
    if (/\s(&|and|@)\s/i.test(source)) return { state: 'clarify', reason: 'intersection' };
    const parts = clean(source.replace(/[;|]/g, ',')).split(',').map(p => p.trim()).filter(Boolean);
    let zip = '', state = '', place = null, named = '';
    // Read the tail first: country, ZIP code, state, then city.
    let street = parts.find(p => /^#?\d/.test(p) && !/^\d{5}(-\d{4})?$/.test(p) && /[a-z]/i.test(p)) || parts[0] || '';
    const tail = parts.slice(parts.indexOf(street) + 1);
    const readTail = text => {
      let rest = text.replace(/\b(usa|u\.s\.a\.|united states|estados unidos)\b\.?$/i, '').trim();
      const z = /(?:^|\s)(\d{5})(?:-\d{4})?$/.exec(rest);
      if (z) { zip = z[1]; rest = rest.slice(0, z.index).trim(); }
      const s = /(?:^|\s)(fl|fla|florida|[a-z]{2})\.?$/i.exec(rest);
      if (s && (/^(fl|fla|florida)$/i.test(s[1]) || (z && !DIRECTION[s[1].toLowerCase()] && !SUFFIX[s[1].toLowerCase()]))) {
        state = /^(fl|fla|florida)$/i.test(s[1]) ? 'FL' : s[1].toUpperCase(); rest = rest.slice(0, s.index).trim();
      }
      return rest;
    };
    let unit = '';
    for (const text of tail) {
      const u = UNIT.exec(text);
      if (u && u.index === 0) { unit = unit || u[1].toUpperCase(); continue; }
      const rest = readTail(text);
      if (!rest) continue;
      const known = PLACES.get(placeKey(rest));
      if (known) place = known; else if (!place && /^[a-z .'’-]{3,}$/i.test(rest)) named = rest;
    }
    if (!tail.length || (!zip && !state && !place && !named)) street = readTail(street);
    const u = UNIT.exec(street);
    if (u) { unit = u[1].toUpperCase(); street = (street.slice(0, u.index) + ' ' + street.slice(u.index + u[0].length)).replace(/\s+/g, ' ').trim(); }
    street = street.replace(/\b([nsew])\.\s?([nsew])\.?(?=\s|$)/gi, '$1$2').replace(/\./g, ' ').replace(/[^a-z0-9'’&\- ]/gi, ' ').replace(/\s+/g, ' ').trim();
    let words = street ? street.split(' ') : [];
    const wholePlace = !place && words.length && PLACES.get(placeKey(words.join(' ')));
    if (wholePlace && !tail.length) return { state: 'clarify', reason: 'place', place: wholePlace, zip };
    // "2001 N Ocean Blvd Fort Lauderdale" has no comma. The city must follow a street type or number.
    if (!place && words.length > 2) {
      const found = trailingPlace(words), before = found && words[words.length - found.size - 1];
      if (found && words.length > found.size + 1 && (SUFFIX[before.toLowerCase()] || /^\d+(st|nd|rd|th)?$/i.test(before) || DIRECTION[before.toLowerCase()] || u)) {
        place = found.place; words = words.slice(0, -found.size);
      }
    }
    if (!words.length) return zip ? { state: 'clarify', reason: 'zip', zip } : { state: 'incomplete', reason: 'empty' };

    let number = '';
    const first = /^(\d+)[a-z]?(?:-\d+)?$/i.exec(words[0]);
    if (first && !/^\d+(st|nd|rd|th)$/i.test(words[0])) { number = first[0].split('-')[0].toUpperCase(); words = words.slice(1); }
    let direction = '';
    const joined = (words[0] || '') + (words[1] || '');
    if (words.length > 2 && /^(north|south)(east|west)$/i.test(joined)) { direction = DIRECTION[joined.toLowerCase()]; words = words.slice(2); }
    else if (words.length > 2 && /^[ns]$/i.test(words[0]) && /^[ew]$/i.test(words[1])) { direction = joined.toUpperCase(); words = words.slice(2); }
    else if (words.length > 1 && DIRECTION[words[0].toLowerCase()]) { direction = DIRECTION[words[0].toLowerCase()]; words = words.slice(1); }
    if (!direction && words.length > 2 && DIRECTION[words.at(-1).toLowerCase()] && SUFFIX[words.at(-2).toLowerCase()]) { direction = DIRECTION[words.at(-1).toLowerCase()]; words = words.slice(0, -1); }
    let suffix = '';
    if (words.length > 1 && SUFFIX[words.at(-1).toLowerCase()]) { suffix = SUFFIX[words.at(-1).toLowerCase()]; words = words.slice(0, -1); }
    const name = words.map(w => w.replace(/^(\d+)(?:st|nd|rd|th)$/i, '$1').toUpperCase());
    const result = { state: 'ready', number, direction, name, suffix, unit, zip, place, region: state };
    result.label = [number, direction, ...name, suffix].filter(Boolean).join(' ');

    if (state && state !== 'FL') return { ...result, state: 'outside', reason: 'state', where: named || state };
    if (place && !place.supported) return { ...result, state: 'outside', reason: 'city', where: place.name, county: place.county };
    if (named) return { ...result, state: 'outside', reason: 'city', where: named.replace(/\s+/g, ' ') };
    const supportedZip = !zip || SUPPORTED.some(c => c.zips.includes(zip));
    if (!place && !supportedZip) return { ...result, state: 'outside', reason: 'zip', where: 'ZIP code ' + zip };
    result.mailingCity = !!place && !supportedZip; // The Postal Service uses "Fort Lauderdale" well past the city limits.

    if (!name.length || (name.length === 1 && (DIRECTION[name[0].toLowerCase()] || (SUFFIX[name[0].toLowerCase()] && !number)))) return { ...result, state: 'incomplete', reason: number ? 'street' : 'empty' };
    if (!number && !suffix && name.length === 1 && (/^\d+$/.test(name[0]) || name[0].length < 3)) return { ...result, state: 'incomplete', reason: 'street' };
    if (name.join('').replace(/[^A-Z0-9]/g, '').length < 1) return { ...result, state: 'incomplete', reason: 'empty' };
    return result;
  }

  const literal = word => word.replace(/['’]/g, '.?').replace(/&/g, '.').replace(/[^A-Z0-9.?-]/g, '');
  function addressPattern(p) {
    const directions = { N:'(N|NORTH)', S:'(S|SOUTH)', E:'(E|EAST)', W:'(W|WEST)' };
    const lead = p.number ? '^' + p.number + ' +' : '(^| )';
    // The city adds extra spaces in places, so match one or more.
    const direction = p.direction ? (directions[p.direction] || p.direction) + ' +' : p.number ? '((N|S|E|W|NE|NW|SE|SW) +)?' : '';
    return lead + direction + p.name.map(literal).join(' +') + (p.suffix ? ' +' + (STORED[p.suffix] || p.suffix) : '') + END;
  }

  function request(filters, after) {
    const url = new URL(RECORDS), q = url.searchParams;
    q.set('select', SELECT);
    for (const [key, value] of filters) q.append(key, value);
    if (after) {
      // Continue after the last row shown. New filings can't shift or repeat a page.
      const number = '"' + String(after.permit_number).replace(/["\\]/g, '') + '"';
      if (after.applied_date) q.append('or', '(applied_date.lt.' + after.applied_date.slice(0, 10) + ',and(applied_date.eq.' + after.applied_date.slice(0, 10) + ',permit_number.lt.' + number + '),applied_date.is.null)');
      else { q.append('applied_date', 'is.null'); q.append('permit_number', 'lt.' + number); }
    }
    // Newest first. The permit number settles filings from the same day.
    q.set('order', 'applied_date.desc.nullslast,permit_number.desc');
    q.set('limit', String(PAGE + 1));
    return url.toString();
  }

  function plan(input, field = 'address') {
    if (!FIELDS.includes(field)) throw new Error('Choose a supported search field.');
    if (field === 'address') {
      const parsed = parseAddress(input);
      if (parsed.state !== 'ready') return parsed;
      const filters = [];
      if (!parsed.number) filters.push(['address', 'ilike.*' + parsed.name.map(literal).sort((a, b) => b.length - a.length)[0].replace(/[.?]/g, '*') + '*']);
      filters.push(['address', 'imatch.' + addressPattern(parsed)]);
      return { ...parsed, field, filters };
    }
    const q = clean(input).replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    const letters = q.replace(/[^a-z0-9]/gi, '');
    if (letters.length < 3) return { state: 'incomplete', reason: field === 'permit_number' ? 'permit' : 'short', field };
    if (field === 'permit_number') return { state: 'ready', field, label: q.toUpperCase(), filters: [[field, 'eq.' + q.toUpperCase().replace(/\s/g, '')]] };
    return { state: 'ready', field, label: q, filters: [[field, 'ilike.*' + q + '*']] };
  }

  const wait = ms => new Promise(done => setTimeout(done, ms));
  async function read(fetcher, url, signal, pause = 350) {
    // The first look at older records can pass the service's three-second limit.
    // The same request normally succeeds once those records are in memory, so ask twice.
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetcher(url, { headers: { apikey: PUBLIC_KEY, Accept: 'application/json' }, credentials: 'omit', signal });
        if (!response.ok) throw Object.assign(new Error('Permit search is unavailable.'), { status: response.status });
        return await response.json();
      } catch (error) {
        const retry = attempt < 2 && !signal?.aborted && (error.status === undefined || error.status >= 500);
        if (!retry) throw error;
        await wait(pause * (attempt + 1));
      }
    }
  }

  async function page(fetcher, plan, { after, signal, pause } = {}) {
    const rows = await read(fetcher, request(plan.filters, after), signal, pause);
    if (!Array.isArray(rows) || rows.length > PAGE + 1 || rows.some(r => !r || typeof r !== 'object' || typeof r.permit_number !== 'string' || (r.address !== null && typeof r.address !== 'string'))) throw new Error('The record service returned an unreadable response.');
    return { rows: rows.slice(0, PAGE), more: rows.length > PAGE };
  }

  // "2001 N OCEAN BLVD #1304,  333" and "2001  N OCEAN BLVD" are one property.
  function baseAddress(value) { return String(value || '').toUpperCase().replace(/[#,].*$/, '').replace(/\s+/g, ' ').trim(); }

  // A missing direction or street type can point to several properties. Ask instead of mixing them.
  function choices(plan, rows) {
    if (plan.field !== 'address' || !plan.number || (plan.direction && plan.suffix)) return [];
    const found = [...new Set(rows.map(r => baseAddress(r.address)).filter(Boolean))];
    return found.length > 1 ? found.sort() : [];
  }

  return Object.freeze({ PAGE, SELECT, FIELDS, SUPPORTED, BROWARD, FLORIDA, parseAddress, addressPattern, plan, request, page, choices, baseAddress });
});
