/* Homepage, search, Site Brief and signup behavior shared by the light pages. */
(() => {
  'use strict';
  const C = window.FloridaSignalClient, S = window.FloridaSignalSearch;
  const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
  const DESK = 'desk@thefloridasignal.com';
  const MONTHS = ['Jan.','Feb.','March','April','May','June','July','Aug.','Sept.','Oct.','Nov.','Dec.'];
  const api = C.apiBase(location.hostname);
  function make(tag, text, attrs = {}) { const n = document.createElement(tag); if (text) n.textContent = text; for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; }
  function link(text, href, attrs) { return make('a', text, { href, ...attrs }); }
  function track(name, properties) { document.dispatchEvent(new CustomEvent('fs-track', { detail: { name, properties } })); }
  // "2026-12-25" and "2026-12-25T22:14:03" are both read as that Eastern calendar day.
  function day(value, year = true) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
    return m ? MONTHS[m[2] - 1] + ' ' + Number(m[3]) + (year ? ', ' + m[1] : '') : '';
  }
  function easternDay(value) {
    const stamp = /(?:Z|[+-]\d\d:\d\d)$/.test(value || '') ? value : value + 'Z', at = new Date(stamp);
    return Number.isNaN(at.valueOf()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  }
  function mailto(subject, body) { return 'mailto:' + DESK + '?subject=' + encodeURIComponent(subject) + (body ? '&body=' + encodeURIComponent(body.replace(/\n/g, '\r\n')) : ''); }

  // When the permit rows were last loaded, from the collector's own clock. Never the page time or the newest filing.
  let loaded = '';
  const loadedNodes = $$('[data-permit-loaded]');
  const health = loadedNodes.length ? fetch(api + '/api/data-health', { cache: 'no-store', credentials: 'omit' })
    .then(r => r.ok ? r.json() : Promise.reject()).then(data => {
      const source = data.sources.find(s => s.id === 'permits');
      if (source.status === 'error' || !source.fetched_at) throw new Error();
      loaded = easternDay(source.fetched_at);
      if (!loaded) throw new Error();
      for (const n of loadedNodes) n.textContent = 'City records last loaded ' + day(loaded) + '.';
    }).catch(() => { for (const n of loadedNodes) n.textContent = 'We can’t confirm right now when city records last loaded.'; }) : Promise.resolve();

  /* ---- Newsletter: one field here, then the existing signup asks for a ZIP code. ---- */
  for (const form of $$('[data-lede-form]')) form.addEventListener('submit', event => {
    event.preventDefault();
    if (form.reportValidity()) document.dispatchEvent(new CustomEvent('fs-signup', { detail: { email: form.elements.email.value.trim(), from: form.querySelector('button') } }));
  });

  /* ---- Permit search ---- */
  const form = $('#record-search');
  if (form && S) {
    const query = $('#record-query'), field = $('#search-field'), status = $('#results-status'), help = $('#search-help'), list = $('#search-results'), more = $('#results-more'), button = $('button', more);
    let run = 0, controller, current, last;
    const news = place => link('Read our reporting', '/news/' + (place ? '?place=broward/' + place : ''));
    function item(...parts) { const li = make('li'); li.append(...parts); return li; }
    function coverage(place) {
      return link('Ask us to add ' + place, mailto('Coverage request: ' + place, 'Please consider adding building permits for ' + place + '.\n\nWhat I’d use them for:\n'), { 'data-coverage': '' });
    }
    function next(items) { const ul = make('ul', '', { class: 'next-steps' }); ul.append(...items); return ul; }
    function brief(address) { return link('Request research on this property', '/site-brief/' + (address ? '?address=' + encodeURIComponent(address) : '') + '#request'); }
    function reset() { list.replaceChildren(); help.replaceChildren(); more.hidden = true; status.className = ''; }
    function say(state, title, ...rest) {
      status.dataset.state = state;
      status.replaceChildren(make('h2', title), ...rest.map(x => typeof x === 'string' ? make('p', x) : x));
    }

    const EXPLAIN = {
      empty: ['Enter an address to search', 'Start with a house number and street, such as 1607 SE 13th Street. A street name alone works too.'],
      street: ['Add the rest of the address', 'We need a street name to search. For example: 1607 SE 13th Street.'],
      link: ['Paste the address instead of the link', 'We can’t open shortened map links. Copy the street address from the map and paste it here.'],
      short: ['Enter at least three letters', 'Short searches match too many unrelated filings.'],
      permit: ['Enter the full permit number', 'City permit numbers look like BLD-GEN-26110537.'],
      zip: ['Add a street address', 'We can’t search permits by ZIP code alone. Enter a street, or turn on ZIP areas in the field map.'],
      intersection: ['Search one street at a time', 'The city files permits by address, not by intersection. Try one of the two street names.']
    };
    function explain(plan) {
      if (plan.state === 'outside') {
        const area = plan.where, title = 'We don’t have permits for ' + area + ' yet';
        const place = plan.county === 'broward' ? S.BROWARD.find(n => n === area) : '';
        say('outside', title, 'Our permit search covers the City of Fort Lauderdale only. That tells you nothing about whether permits have been filed at this address.');
        help.append(next([
          ...(place ? [item(link('See FAA and environmental filings across Broward', '/fort-lauderdale/neighborhoods/'), ' on the field map.')] : []),
          item(news(), ' from around Broward County.'), item(brief([plan.label, area].filter(Boolean).join(', ')), '. We’ll tell you first if we can’t do it.'),
          item(coverage(area), '. This opens an email. It doesn’t sign you up for anything.'),
          item(link('Get The Broward Lede', '/newsletters/'), ', our free weekly email.')]));
      } else if (plan.reason === 'place') {
        const name = plan.place.name;
        if (plan.place.supported) say('clarify', 'Add a street or address', 'Our permit search covers all of ' + name + ', so it needs a street to look for.');
        else { say('outside', 'We don’t have permits for ' + name + ' yet', 'Our permit search covers the City of Fort Lauderdale only. If you meant a street with that name, add the street type, such as Blvd. or Ave.'); help.append(next([item(news()), item(coverage(name), '. This opens an email. It doesn’t sign you up for anything.')])); }
      } else { const [title, text] = EXPLAIN[plan.reason] || EXPLAIN.empty; say(plan.state, title, text); }
    }
    function fact(dl, term, value) { const row = make('div'); row.append(make('dt', term), make('dd', value)); dl.append(row); }
    function result(r) {
      const article = make('article', '', { class: 'record-item' }), h = make('h3');
      const where = (r.address || '').replace(/\s+/g, ' ').replace(/\s*,\s*\d*\s*$/, '').trim();
      h.append(make('span', where || 'No address listed'));
      const dl = make('dl'), value = Number(r.valuation), listed = r.valuation !== null && r.valuation !== '' && Number.isFinite(value) && value > 0;
      // $100,000 is the same cutoff the field map uses for its high-value filings.
      const size = !listed ? 'none' : value >= 100000 ? 'major' : 'minor';
      const worth = make('p', '', { class: 'declared', 'data-value': size }), words = make('div');
      worth.append(make('span', 'Declared value'), make('b', listed ? value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }) : 'None listed', listed ? { class: 'money' } : {}));
      words.append(h, make('p', (r.description || r.permit_type || 'The city lists no description.').trim(), { class: 'work' }));
      const top = make('div', '', { class: 'record-top' }); top.append(words, worth); article.append(top);
      fact(dl, 'Filed', day(r.applied_date) || 'No date listed');
      fact(dl, 'Permit number', r.permit_number);
      fact(dl, 'City status', r.status || 'Not listed');
      fact(dl, 'Issued', day(r.issued_date) || (/^(issued|complete)/i.test(r.status || '') ? 'Yes, date not in our copy' : 'No issue date in our copy'));
      fact(dl, 'Contractor', r.contractor_name || 'None listed');
      article.append(dl);
      const actions = make('div', '', { class: 'record-actions' });
      actions.append(link('See it on the map', '/fort-lauderdale/neighborhoods/?permit=' + encodeURIComponent(r.permit_number)));
      const copy = make('button', 'Copy number and open city portal', { type: 'button', class: 'linklike' });
      copy.addEventListener('click', () => { navigator.clipboard?.writeText(r.permit_number).catch(() => {}); window.open(S.SUPPORTED[0].portal, '_blank', 'noopener'); });
      actions.append(copy); article.append(actions);
      return article;
    }
    function show(page, append) {
      const from = list.children.length;
      for (const row of page.rows) if (!$$('[data-permit]', list).some(n => n.dataset.permit === row.permit_number)) { const node = result(row); node.dataset.permit = row.permit_number; list.append(node); }
      last = page.rows.at(-1); more.hidden = !page.more; button.disabled = false; button.textContent = 'Load older filings';
      const total = list.children.length, what = total === 1 ? '1 filing' : total + ' filings';
      say('results', (page.more ? 'Newest ' + what : what) + ' for ' + (current.field === 'address' ? current.label : '“' + current.label + '”'),
        (page.more ? 'Newest first. Older filings are available below. ' : 'Newest first. That’s every match in our copy. ') + 'City status can change after a record reaches us. The city portal opens on its own search page, so paste the permit number there to check.');
      if (current.unit && !append) help.replaceChildren(make('p', 'This shows the whole building. The city often leaves unit numbers off, so a filing for unit ' + current.unit + ' may not say so.', { class: 'note' }));
      if (append && list.children[from]) { const h = $('h3', list.children[from]); h.tabIndex = -1; h.focus({ preventScroll: false }); }
    }
    async function none() {
      await Promise.race([health, new Promise(done => setTimeout(done, 1500))]);
      const address = current.field === 'address';
      say('none', 'No permits found for ' + (address ? current.label : '“' + current.label + '”'),
        'We searched Fort Lauderdale’s building permits' + (loaded ? ', last loaded ' + day(loaded) : '') + '. That doesn’t mean nothing is happening there. New filings take time to reach us, and planning requests and permits from other cities aren’t in this search.');
      if (current.mailingCity) help.append(make('p', 'ZIP code ' + current.zip + ' has a Fort Lauderdale mailing address, but much of it is outside the city limits. The permit may be with another city or Broward County.', { class: 'note' }));
      help.append(next([item('Check the street number and direction, or search the street name alone.'), item(link('Search the city’s own portal', S.SUPPORTED[0].portal, { target: '_blank', rel: 'noopener' }), '.'), ...(address ? [item(brief(current.label), '.')] : []), item(news(), '.')]));
    }
    async function search(value, append = false) {
      const id = ++run; controller?.abort();
      if (!append) {
        reset();
        try { current = S.plan(value, field.value); } catch (_) { current = { state: 'incomplete', reason: 'empty' }; }
        if (current.state !== 'ready') { explain(current); track('record_search', { record_type: 'permit', status: 'unavailable' }); return; }
        say('loading', 'Searching…');
      } else { button.disabled = true; button.textContent = 'Loading…'; }
      controller = new AbortController(); const own = controller, timer = setTimeout(() => own.abort(), 16000);
      try {
        const page = await S.page((...a) => fetch(...a), current, { after: append ? last : null, signal: own.signal });
        if (id !== run) return;
        const options = append ? [] : S.choices(current, page.rows);
        if (options.length) {
          say('clarify', 'Which address did you mean?', 'More than one property matches ' + current.label + '.');
          const row = make('div', '', { class: 'choices' });
          for (const o of options) { const b = make('button', o, { type: 'button', class: 'btn ghost' }); b.addEventListener('click', () => { query.value = o; submit(); }); row.append(b); }
          help.append(row);
        } else if (!page.rows.length && !append) await none();
        else show(page, append);
        track('record_search', { record_type: 'permit', result_count: page.rows.length, status: 'available' });
      } catch (error) {
        if (id !== run) return;
        if (append) { button.disabled = false; button.textContent = 'Try loading older filings again'; help.replaceChildren(make('p', 'Older filings didn’t load. The ones above are still good.', { class: 'note' })); return; }
        say('unavailable', 'Permit search isn’t working right now', 'The records didn’t load, so this is not a result for your search. Try again in a minute.');
        const again = make('button', 'Try again', { type: 'button', class: 'btn ghost' }); again.addEventListener('click', () => search(query.value));
        const p = make('p'); p.append(link('Search the city’s own portal', S.SUPPORTED[0].portal, { target: '_blank', rel: 'noopener' }), ' instead.');
        help.append(again, p); track('record_search', { record_type: 'permit', status: 'unavailable' });
      } finally { clearTimeout(timer); }
    }
    function submit(push = true) {
      if (push) { const url = new URL(location.href); url.search = ''; if (query.value.trim()) url.searchParams.set('q', query.value.trim()); if (field.value !== 'address') url.searchParams.set('field', field.value); history.pushState(null, '', url); }
      search(query.value);
    }
    function read() {
      const p = new URLSearchParams(location.search); query.value = (p.get('q') || '').slice(0, 120); const f = p.get('field');
      field.value = S.FIELDS.includes(f) ? f : /^[A-Z]{3}\d?-[A-Z0-9_.-]+$/i.test(query.value.trim()) ? 'permit_number' : 'address';
      if (p.has('q')) search(query.value); else { reset(); status.replaceChildren(); delete status.dataset.state; }
    }
    form.addEventListener('submit', event => { event.preventDefault(); submit(); });
    button.addEventListener('click', () => search(query.value, true));
    addEventListener('popstate', read); read();
  }

  /* ---- Site Brief request ---- */
  const brief = $('#brief-form');
  if (brief) {
    const asked = new URLSearchParams(location.search).get('address');
    if (asked) { const [street, ...city] = asked.slice(0, 160).split(','); brief.elements.address.value = street.trim(); brief.elements.city.value = city.join(',').trim(); }
    const status = $('#brief-status'), names = { name: 'your name', email: 'your email address', address: 'the property address', city: 'the city or town', question: 'what you need to know' };
    brief.addEventListener('submit', event => {
      event.preventDefault(); status.replaceChildren(); let first = null;
      for (const [key, label] of Object.entries(names)) {
        const el = brief.elements[key], value = el.value.trim(), bad = !value || (key === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
        const wrap = el.closest('.field'); $('.field-error', wrap)?.remove(); el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby');
        if (bad) { const id = el.id + '-error'; wrap.append(make('p', key === 'email' && value ? 'Check the email address.' : 'Enter ' + label + '.', { class: 'field-error', id })); el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', id); first = first || el; }
      }
      if (first) { first.focus(); return; }
      const v = key => brief.elements[key].value.trim();
      const body = ['Site Brief request', '', 'Name: ' + v('name'), 'Email: ' + v('email'), ...(v('company') ? ['Company: ' + v('company')] : []), 'Property: ' + v('address') + ', ' + v('city'), '', 'What I need to know:', v('question'), ...(v('details') ? ['', 'More details:', v('details')] : [])].join('\n');
      const href = mailto('Site Brief request: ' + v('address'), body);
      const copy = make('button', 'Copy my request', { type: 'button', class: 'btn ghost' });
      copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText('To: ' + DESK + '\n\n' + body); copy.textContent = 'Copied'; } catch (_) { copy.textContent = 'Couldn’t copy. Select the text below.'; } });
      const row = make('div', '', { class: 'actions' }); row.append(link('Open the email again', href, { class: 'btn ghost' }), copy);
      status.append(make('h3', 'Your email is ready to send'), make('p', 'We’ve opened your email app with your request filled in. Nothing reaches us until you press send there. If it didn’t open, copy the request and send it to ' + DESK + '.'), row, make('pre', body));
      track('brief_inquiry', { status: 'pending' });
      location.href = href;
    });
  }
  document.addEventListener('click', event => { if (event.target.closest('[data-coverage]')) track('coverage_request', { status: 'pending' }); });

  /* ---- This week's permits. Loads only when the map is near the screen. ---- */
  const week = $('[data-week-map]');
  if (week) {
    const box = $('#week-map'), caption = $('[data-week-caption]');
    function css(href) { return new Promise((ok, no) => { const l = make('link', '', { rel: 'stylesheet', href }); l.onload = ok; l.onerror = no; document.head.append(l); }); }
    function script(src) { return new Promise((ok, no) => { const s = make('script', '', { src }); s.onload = ok; s.onerror = no; document.head.append(s); }); }
    async function draw() {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 20000), root = '/assets/site-20261129/maps/leaflet-1.9.4/leaflet';
      try {
        const read = () => C.fieldRecords((...a) => fetch(...a), new Date(), controller.signal);
        const [data] = await Promise.all([read().catch(() => new Promise(r => setTimeout(r, 600)).then(read)), css(root + '.css'), script(root + '.js')]);
        box.replaceChildren();
        const L = window.L, map = L.map(box, { scrollWheelZoom: false, preferCanvas: true, minZoom: 10, maxZoom: 18, zoomSnap: .5 });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
        const spots = new Map();
        for (const r of data.rows) { const key = r.lat.toFixed(5) + ',' + r.lon.toFixed(5); if (!spots.has(key)) spots.set(key, []); spots.get(key).push(r); }
        for (const rows of spots.values()) {
          const popup = make('div'), first = rows[0];
          popup.append(make('b', (first.address || 'No address listed').replace(/\s+/g, ' ')), make('p', rows.length === 1 ? 'Filed ' + day(first.applied_date) + ': ' + first.permit_type : rows.length + ' applications this week'));
          popup.append(rows.length === 1 || !first.address ? link('See the filing', '/search/?field=permit_number&q=' + encodeURIComponent(first.permit_number)) : link('See the filings', '/search/?q=' + encodeURIComponent(first.address.replace(/[#,].*$/, '').replace(/\s+/g, ' ').trim())));
          L.circleMarker([first.lat, first.lon], { radius: 5 + Math.min(7, Math.sqrt(rows.length)), color: '#ffffff', weight: 1.5, fillColor: '#00655f', fillOpacity: .85 }).bindPopup(popup).addTo(map);
        }
        map.fitBounds([[26.085, -80.2], [26.21, -80.09]]);
        const days = data.rows.map(r => r.applied_date).sort();
        caption.textContent = data.rows.length.toLocaleString('en-US') + ' permit applications filed in Fort Lauderdale from ' + day(days[0], false) + ' to ' + day(days.at(-1)) + '. Tap a dot to see what was filed. Filings without a mapped address aren’t shown.';
        week.dataset.state = 'ready'; week.fsMap = map;
      } catch (_) {
        week.dataset.state = 'unavailable';
        box.replaceChildren(make('p', 'This week’s permits didn’t load. The map isn’t empty, it’s unavailable.'));
        const again = make('button', 'Try again', { type: 'button', class: 'btn ghost' }); again.onclick = () => { box.replaceChildren(make('p', 'Loading this week’s permits…')); draw(); }; box.append(again);
      } finally { clearTimeout(timer); }
    }
    new IntersectionObserver(([entry], seen) => { if (entry.isIntersecting) { seen.disconnect(); draw(); } }, { rootMargin: '300px' }).observe(week);
  }
})();
