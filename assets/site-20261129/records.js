/* The applications behind a count. Any element with data-records opens the matching filings, for the same place, dates and type of work.
   Records come from the city permit data the permit search already reads. The rules for counting match publication-client/research_data.py. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else { root.FloridaSignalRecords = api; api.start(); }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const FREE = 5;
  const TYPES = {
    build: ['New Construction Permit'], demo: ['Demolition Permit'], alter: ['Alteration Permit'], addition: ['Addition Permit', 'Residential Addition Permit'],
    pool: ['Pool-Spa-Fountain Permit'], dock: ['Boatlift-Dock-Seawall-Pile Permit'], window: ['Walk-Thru - Window and Door', 'Window and Door Permit'],
    roof: ['Walk-Thru - Re-Roof', 'Re-Roof Permit'], shutter: ['Shutter Permit', 'Walk-Thru - Shutters'], generator: ['Generator Permit']
  };
  const NAME = {
    build: 'New construction', demo: 'Demolition', alter: 'Alterations', addition: 'Additions', pool: 'Pools and spas', dock: 'Waterfront work', window: 'Windows and doors', roof: 'Re-roofing', shutter: 'Shutters', generator: 'Generators',
    home: 'Home and building improvements', paired: 'Demolition and new construction', impact: 'Impact protection mentions', all: 'All permit filings', plans: 'Early planning requests', overlap: 'Plans on vacant commercial land', vc: 'Vacant commercial land', vr: 'Vacant residential land', vi: 'Vacant industrial land'
  };
  const PARTS = { home: ['roof', 'window', 'pool', 'addition', 'shutter', 'generator'], paired: ['build', 'demo'] };
  // These counts come from sources the public records don't carry row by row. Say so, and offer what can be opened.
  const CLOSED = {
    impact: ['The city’s full descriptions, where the word “impact” appears, aren’t in the public copy of these records yet, so we can’t list them here.', 'window', 'See window and door applications for these dates'],
    plans: ['Early planning requests aren’t in the public copy of the records yet, so we can’t list them here. The city’s portal has each one.', '', 'Open the city’s planning portal', 'https://aca-prod.accela.com/FTL/Cap/CapHome.aspx?module=Planning'],
    overlap: ['Early planning requests aren’t in the public copy of the records yet, so we can’t list them here. The city’s portal has each one.', '', 'Open the city’s planning portal', 'https://aca-prod.accela.com/FTL/Cap/CapHome.aspx?module=Planning'],
    vc: ['This count is of land parcels, not applications. Look up any one of them by address.', '', 'Look up a property', '/research/#parcel'],
    vr: ['This count is of land parcels, not applications. Look up any one of them by address.', '', 'Look up a property', '/research/#parcel'],
    vi: ['This count is of land parcels, not applications. Look up any one of them by address.', '', 'Look up a property', '/research/#parcel']
  };

  /* ---- counting, as the daily file does it ---- */
  const NUMBER = /^(BLD|ELE|PLB|MEC)-[A-Z0-9]+-(\d{4})(\d{4})$/, WALK = /^BLD-([A-Z]+)-WT-(\d{4})(\d{4})$/, OFFICE = /^BLD-(CRR|PR|VOID|COC)-(\d{4})(\d{4})$/;
  function identity(number) {
    const walk = WALK.exec(number);
    if (walk) return 'WT-' + walk[1] + '|' + walk[2] + '|' + walk[3];
    const m = NUMBER.exec(number);
    return m && !OFFICE.test(number) ? m[1] + '|' + m[2] + '|' + m[3] : number;
  }
  const street = address => (address || '').toUpperCase().split(',')[0].replace(/\s*(?:#|\b(?:UNIT|APT|STE|SUITE)\b).*$/, '').replace(/[^A-Z0-9]+/g, ' ').trim();
  const layerOf = type => Object.keys(TYPES).find(k => TYPES[k].includes(type)) || '';
  function inside(x, y, rings) {
    const hit = ring => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) on = !on; } return on; };
    return hit(rings[0]) && !rings.slice(1).some(hit);
  }
  // One application can hold a temporary number and then a final one. Keep the earlier filing, and the one with a location on a tie.
  function once(rows) {
    const kept = new Map();
    for (const r of rows) {
      const key = r.layer + '|' + identity(r.number), old = kept.get(key), placed = r.lat !== null && r.lat !== undefined;
      if (!old || r.date < old.date || (r.date === old.date && placed && (old.lat === null || old.lat === undefined))) kept.set(key, r);
    }
    return [...kept.values()];
  }
  function matching(rows, ask) {
    let out = ask.layer === 'all' ? rows.slice() : once(rows);
    if (ask.layer === 'paired') {
      const at = k => new Set(out.filter(r => r.layer === k).map(r => street(r.address)).filter(Boolean)), build = at('build'), demo = at('demo');
      out = out.filter(r => build.has(street(r.address)) && demo.has(street(r.address)));
    }
    return out.sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number));
  }
  const addresses = rows => new Set(rows.map(r => street(r.address)).filter(Boolean)).size;
  function clean(ask) {
    const day = v => /^\d{4}-\d\d-\d\d$/.test(v || '') ? v : '';
    return { layer: Object.hasOwn(NAME, ask.layer) ? ask.layer : '', area: String(ask.area || '').slice(0, 90), from: day(ask.from), to: day(ask.to), applications: Number.isInteger(ask.applications) ? ask.applications : null, addresses: Number.isInteger(ask.addresses) ? ask.addresses : null, count: Number.isInteger(ask.count) ? ask.count : null, sample: ask.sample === true, unit: ask.unit === 'parcels' ? 'parcels' : 'addresses', place: String(ask.place || ask.area || '').slice(0, 90), dates: String(ask.dates || '').slice(0, 60) };
  }
  /* ---- the public records ---- */
  const API = 'https://jrjewmzkyluxdywyusrw.supabase.co/rest/v1/permits', KEY = 'sb_publishable_dEyBjKE_vcTj3YYx4p6XvA_xnkVW3Wb'; // Public by design, as in the permit search.
  const SELECT = 'permit_number,permit_type,address,applied_date,status,description,lat,lon';
  let shapes;
  const outline = name => (shapes = shapes || fetch('/assets/site-20261129/ftl-neighborhoods.geojson').then(r => { if (!r.ok) throw Error('areas'); return r.json(); })).then(g => {
    const f = g.features.find(x => x.properties.OFFICIALNAME.trim() === name); if (!f) throw Error('area');
    return f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  });
  // City descriptions sometimes open with a homeowner's name, or hold nothing else. The list leaves names out.
  const WORK = /\b(?:force|main\b|utility|conduit|(?:re)?install|replac|repalc|retrofit|remov|remodel|renovat|repair|build|built|construct|demo|re-?roof|roof|add|new\b|change|chang|convert|enclos|extend|raise|swap|exchange|supply|furnish|provide|window|door|impact|shutter|slid|front|garage|generator|kw\b|pool|spa\b|dock|seawall|lift|pile|piling|kitchen|bath|unit|interior|exterior|alter|tenant|buildout|build-out|addition|deck|patio|pergola|fence|gate|sign|phase|revis|permit|tile|shingle|metal|flat|tpo\b|modified|structur|concrete|balcon|stair|elevator|ramp|ada\b|wall|partition|office|suite|floor|lobby|restaurant|retail|store|duplex|townho|home|house|sfr|single|family|residential|commercial|total|partial|strip|gut|tank|gas|electric|plumb|mechanical|sewer|water|drain|pav|landscap|temporary|temp\b|shed|canopy|awning|screen|cabana|gazebo|storage|warehouse|hangar|church|school|hotel|condo|marina|boat|fire|hvac|a\/c|ac\b|solar|ev\b|charg|\d)/i;
  function note(text) {
    const at = text.search(WORK); if (at < 0) return text.split(' ').length > 4 ? text : '';
    const lead = text.slice(0, at).trim(); return at && lead.split(/\s+/).length <= 4 && !/^(?:to|the|a|an|for|full|all|and|of|this|proposed|existing|complete|level|minor|major|after|atf)\b/i.test(lead) ? text.slice(at) : text;
  }
  const tidy = r => ({ number: r.permit_number, type: r.permit_type || '', layer: layerOf(r.permit_type), address: (r.address || '').replace(/\s+/g, ' ').trim(), date: r.applied_date.slice(0, 10), status: r.status || '', note: note((r.description || '').replace(/\s+/g, ' ').trim()), lat: r.lat, lon: r.lon });
  async function read(ask, need, signal) {
    const polys = ask.area ? await outline(ask.area) : null, size = need < Infinity && ask.layer !== 'paired' ? 100 : 1000, rows = [];
    const q = new URLSearchParams({ select: SELECT, region: 'eq.FTL', and: `(applied_date.gte.${ask.from},applied_date.lte.${ask.to})`, order: 'applied_date.desc,permit_number.asc', limit: size });
    if (ask.layer !== 'all') q.set('permit_type', 'in.(' + (PARTS[ask.layer] || [ask.layer]).flatMap(k => TYPES[k]).map(t => '"' + t + '"').join(',') + ')');
    if (polys) { const xs = polys.flatMap(p => p[0].map(v => v[0])), ys = polys.flatMap(p => p[0].map(v => v[1])); q.append('lon', 'gte.' + Math.min(...xs)); q.append('lon', 'lte.' + Math.max(...xs)); q.append('lat', 'gte.' + Math.min(...ys)); q.append('lat', 'lte.' + Math.max(...ys)); }
    for (let offset = 0; ; offset += size) {
      q.set('offset', offset);
      const res = await fetch(API + '?' + q, { headers: { apikey: KEY }, signal });
      if (!res.ok) throw Error('records');
      const page = await res.json();
      rows.push(...page.map(tidy).filter(r => !polys || (r.lat !== null && polys.some(p => inside(r.lon, r.lat, p)))));
      // One extra page guards against a filing's second number falling just past the edge.
      if (page.length < size || (need < Infinity && ask.layer !== 'paired' && once(rows).length >= need + 5)) break;
    }
    return matching(rows, ask).slice(0, need);
  }
  // The five newest are free. Everything else comes from the member service, when it offers it.
  // Impact mentions come from a dated count. Its five newest applications travel with the page when the desk has cleared them.
  const SERVED = ['impact'], sample = (ask, signal) => fetch('/assets/site-20261129/' + ask.layer + '-newest.json', { signal }).then(r => { if (!r.ok) throw Error('records'); return r.json(); });
  const source = {
    newest: (ask, signal) => CLOSED[ask.layer] ? sample(ask, signal) : read(ask, FREE, signal),
    closed: (ask, member) => CLOSED[ask.layer] && !(member?.records && SERVED.includes(ask.layer)) && !(ask.sample && !ask.area) ? CLOSED[ask.layer] : null
  };

  /* ---- the panel ---- */
  const MONTHS = ['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
  const ap = (d, year) => MONTHS[Number(d.slice(5, 7)) - 1] + ' ' + Number(d.slice(8)) + (year ? ', ' + d.slice(0, 4) : '');
  const span = (a, b) => ap(a, a.slice(0, 4) !== b.slice(0, 4)) + ' – ' + ap(b, true);
  const many = (n, one, more) => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : more || one + 's');
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k !== null && k !== undefined && k !== '')); return n; };
  const nice = text => String(text || '').toLowerCase().replace(/(^|[\s\-\/(])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Ne|Nw|Se|Sw)\b/g, m => m.toUpperCase());
  const CLOSE = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  let box, running;

  function entry(r, member, add) {
    const main = el('div', { className: 'rec-main' }, el('b', { textContent: r.address ? nice(r.address) : 'No address listed' }), el('p', { textContent: [r.type, r.note && r.note !== r.type ? r.note : ''].filter(Boolean).join('. ') }));
    const side = el('div', { className: 'rec-side' }, el('time', { dateTime: r.date, textContent: ap(r.date, true) }), el('span', { textContent: r.status }), el('a', { href: '/search/?q=' + encodeURIComponent(r.number), textContent: r.number }));
    const li = el('li', {}, main, side), row = el('div', { className: 'rec-row' });
    // Follow buttons exist only when membership is on.
    if (member?.button && r.address) row.append(member.button(lot(r.parcel) ? { do: 'watch', kind: 'property', id: r.parcel, name: nice(r.address) } : { do: 'watch', kind: 'address', id: nice(r.address), name: nice(r.address) }));
    add?.({ r, li, main, side, row });
    if (row.childNodes.length) li.append(row);
    return li;
  }
  const lot = parcel => /^\w{12}$/.test(parcel || '');
  function heading(ask) {
    return [NAME[ask.layer], (ask.place || 'Fort Lauderdale') + ', ' + (ask.dates || span(ask.from, ask.to))];
  }
  function total(ask, rows) {
    const n = rows ? rows.length : ask.applications, a = rows ? addresses(rows) : ask.addresses;
    if (n === null || n === undefined) return ask.count ? many(ask.count, ask.unit === 'parcels' ? 'parcel' : 'address', ask.unit) : a ? many(a, 'address', 'addresses') : '';
    const what = ask.layer === 'all' ? many(n, 'filing') : many(n, 'application');
    return a ? what + ' at ' + many(a, 'address', 'addresses') : what;
  }
  const WHY = ask => ask.layer !== 'all' && ask.applications && ask.applications === ask.addresses ? '' : ask.layer === 'all' ? 'Filings include revisions and contractor paperwork, and one address can have several.' : ask.layer === 'paired' ? 'Every address here has filed for both. The two filings may cover different work.' : 'One address can have more than one application.';

  function shell(ask) {
    box?.remove();
    const [title, where] = heading(ask), shut = el('button', { type: 'button', className: 'rec-shut', innerHTML: CLOSE });
    shut.setAttribute('aria-label', 'Close');
    box = el('dialog', { className: 'rec' }, el('div', { className: 'rec-head' }, el('div', {}, el('h2', { id: 'rec-title', textContent: title }), el('p', { textContent: where })), shut), el('div', { className: 'rec-body' }));
    box.setAttribute('aria-labelledby', 'rec-title');
    shut.onclick = () => box.close();
    box.onclick = e => { if (e.target === box) box.close(); };
    const mine = box; box.onclose = () => { running?.abort(); mine.remove(); };
    document.body.append(box); box.showModal();
    return box.querySelector('.rec-body');
  }
  async function open(asked) {
    const ask = clean(asked); if (!ask.layer) return;
    const member = window.fsMember, body = shell(ask), closed = source.closed(ask, member), known = total(ask);
    const count = el('p', { className: 'rec-count', textContent: known });
    if (closed) {
      const [text, layer, label, href] = closed, go = layer ? el('button', { type: 'button', className: 'rec-go', textContent: label }) : el('a', { className: 'rec-go', href, textContent: label });
      if (layer) go.onclick = () => open({ ...ask, layer, applications: null, addresses: null });
      if (href?.startsWith('http')) { go.target = '_blank'; go.rel = 'noopener'; }
      if (href?.startsWith('/')) go.onclick = () => box.close();
      body.replaceChildren(count, el('p', { className: 'rec-note', textContent: text }), el('p', {}, go));
      return;
    }
    if (!ask.from || !ask.to) return;
    const wait = el('p', { className: 'rec-note', textContent: 'Finding the records…' }); wait.setAttribute('role', 'status');
    body.replaceChildren(count, wait);
    running?.abort(); running = new AbortController();
    const signal = running.signal;
    try {
      if (api.pro && member?.records) return api.pro.list(body, ask, await member.records(ask, signal), member);
      const rows = await source.newest(ask, signal);
      if (signal.aborted) return;
      if (!rows.length) { wait.textContent = 'No matching records came back for these dates.'; return; }
      const all = ask.applications !== null && rows.length >= ask.applications;
      body.replaceChildren(count, known && WHY(ask) ? el('p', { className: 'rec-why', textContent: WHY(ask) }) : '', el('h3', { textContent: all ? 'Every match, newest first' : 'The ' + (rows.length === 1 ? 'newest' : rows.length + ' newest') }), el('ol', { className: 'rec-list' }, ...rows.map(x => entry(x, member))), all ? el('p', { className: 'rec-more', textContent: 'That’s all of them.' }) : more(ask, member, rows, signal), member?.saveSearch ? el('div', { className: 'rec-acts rec-save' }, member.saveSearch(ask, heading(ask).join(', '))) : '');
    } catch (e) { if (e.name !== 'AbortError') wait.textContent = 'The records aren’t answering right now. This isn’t a report of zero activity. Try again in a minute.'; }
  }
  function more(ask, member, rows, signal) {
    const free = el('p', { className: 'rec-more' }, 'Looking for one address? ', el('a', { href: '/search/', textContent: 'Search every permit free' }));
    return api.pro && member?.offer ? api.pro.offer(ask, member, rows, signal, free) : free;
  }

  function start() {
    document.addEventListener('click', e => {
      const at = e.target.closest?.('[data-records]'); if (!at || e.metaKey || e.ctrlKey || e.shiftKey) return;
      let ask; try { ask = JSON.parse(at.dataset.records); } catch (_) { return; }
      e.preventDefault(); e.stopPropagation(); open(ask);
    }, true);
  }
  // The paid list lives in its own file and adds itself here. Without that file, the page stops at the five newest.
  const api = { FREE, TYPES, NAME, PARTS, identity, street, layerOf, once, matching, addresses, clean, read, note, source, open, start, tidy, pro: null, kit: { API, KEY, el, nice, ap, many, lot, entry, heading, total, WHY } };
  return api;
});
