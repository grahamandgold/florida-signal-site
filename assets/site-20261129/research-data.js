// Sums over the daily research file. publication-client/research_data.py does the same work at build time.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FloridaSignalResearch = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const FILE = '/assets/site-20261129/research-data.json', DAY = 86400000, SMALL = 20;
  const MONTHS = ['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
  const valid = s => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  const shift = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
  const span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY) + 1;
  const ap = (day, year = true) => { const [y, m, d] = day.split('-').map(Number); return MONTHS[m - 1] + ' ' + d + (year ? ', ' + y : ''); };
  const dates = (a, b) => ap(a, a.slice(0, 4) !== b.slice(0, 4)) + ' – ' + ap(b);

  function check(data) {
    if (!data || data.version !== 1 || !valid(data.from) || !valid(data.through) || !Array.isArray(data.applications) || !Array.isArray(data.filings) ||
      data.filings.length !== span(data.from, data.through) || data.areas?.length !== 86) throw Error('Research file unreadable');
    return data;
  }
  let pending;
  function load(fetcher = (...a) => fetch(...a)) {
    pending = pending || fetcher(FILE).then(r => { if (!r.ok) throw Error('Research file unavailable'); return r.json(); }).then(check);
    pending.catch(() => { pending = null; });
    return pending;
  }
  // The last N days, or a chosen range, kept inside the dates the file covers.
  function window(data, choice) {
    if (Number.isInteger(+choice)) return { start: shift(data.through, 1 - choice), end: data.through, days: +choice };
    const [a, b] = String(choice).split('_');
    if (!valid(a) || !valid(b) || a > b || a < data.from || b > data.through) return null;
    return { start: a, end: b, days: span(a, b) };
  }
  function tally(data, layer, start, end) {
    const a = span(data.from, start) - 1, b = span(data.from, end) - 1, k = data.layers.indexOf(layer);
    const places = new Set(), areas = data.areas.map(() => new Set()), counts = data.areas.map(() => 0); let applications = 0;
    for (const [day, kind, place, ...found] of data.applications) {
      if (kind !== k || day < a || day > b) continue;
      applications++;
      if (place >= 0) places.add(place);
      for (const i of found) { counts[i]++; if (place >= 0) areas[i].add(place); }
    }
    return { applications, addresses: places.size, areas: areas.map(s => s.size), areaApplications: counts, sets: areas, places };
  }
  // Addresses that appear under both types of work in the same window.
  function both(data, one, two, start, end) {
    const a = tally(data, one, start, end), b = tally(data, two, start, end);
    const shared = (x, y) => [...x].filter(v => y.has(v)).length;
    return { addresses: shared(a.places, b.places), areas: a.sets.map((s, i) => shared(s, b.sets[i])) };
  }
  // Planning, impact and vacant land come from counts with their own dates. Newer counts travel in the daily file.
  function fixedDates(data, key) {
    const part = data?.fixed?.[key];
    return part ? part.from ? dates(part.from, part.through) : ap(part.through) : '';
  }
  function useFixed(data, rows) {
    const put = { plans: ['plans', 'overlap'], impact: ['window', 'impact'], land: ['plots', 'vr', 'vc', 'vi'] };
    for (const [key, names] of Object.entries(put)) {
      const areas = data?.fixed?.[key]?.areas;
      if (areas) for (const r of rows) names.forEach((name, i) => { r[name] = areas[r.official.trim()]?.[i] || 0; });
    }
  }
  function filings(data, start, end, key = 'filings') {
    return data[key].slice(Math.max(0, span(data.from, start) - 1), span(data.from, end)).reduce((n, x) => n + x, 0);
  }
  const overlaps = (list, a, b) => (list || []).some(([x, y]) => x <= b && y >= a);
  /* The same number of days just before. `reason` says why a change can't be stated:
     early  the earlier period starts before the comparable records do
     gap    city records are missing from one of the two periods */
  function compare(data, layer, start, end, count) {
    const length = span(start, end), from = shift(start, -length), to = shift(start, -1);
    const list = data.gaps[layer], now = count(start, end);
    if (from < data.from) return { now, before: null, from, to, reason: 'early' };
    const before = count(from, to);
    const gap = (list || []).find(([x, y]) => x <= end && y >= from);
    if (gap) return { now, before, from, to, gap, reason: 'gap' };
    const change = now - before;
    return { now, before, from, to, reason: null, change, percent: before >= SMALL && now + before >= 2 * SMALL ? Math.round(100 * change / before) : null };
  }
  const plural = (n, one, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many);
  function sentence(result, days) {
    const prior = 'the ' + (days === 7 ? 'week' : plural(days, 'day')) + ' before (' + dates(result.from, result.to) + ')';
    if (result.reason === 'early') return 'No fair comparison yet. The city’s records use one consistent set of labels from May 1, 2026, and the earlier period starts before that.';
    if (result.reason === 'gap') return 'We aren’t showing a change here. Some city records from ' + dates(...result.gap) + ' never reached us, so the two periods don’t match.';
    const before = result.before.toLocaleString('en-US');
    if (!result.change) return 'The same as ' + prior + '.';
    const way = result.change > 0 ? 'Up' : 'Down';
    if (result.percent === null) return way + ' from ' + before + ' in ' + prior + '. The numbers are too small to call a trend.';
    if (Math.abs(result.percent) < 10) return 'About the same as ' + prior + ', which had ' + before + '.';
    return way + ' ' + Math.abs(result.percent) + '% from ' + before + ' in ' + prior + '.';
  }
  return Object.freeze({ FILE, SMALL, check, load, window, tally, both, filings, fixedDates, useFixed, compare, sentence, overlaps, dates, ap, shift, span, valid, plural });
});
