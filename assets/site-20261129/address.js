// Finds any Broward property by address or folio in the county's parcel service. Used by Property lookup and What's nearby.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FloridaSignalAddress = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const SERVICE = 'https://services.arcgis.com/JMAJrTsHNLrSsWf5/arcgis/rest/services/PARCEL_POLY_BCPA_TAXROLL/FeatureServer/0/query';
  const PARTS = ['SITUS_STREET_NUMBER', 'SITUS_STREET_DIRECTION', 'SITUS_STREET_NAME', 'SITUS_STREET_TYPE', 'SITUS_STREET_POST_DIR'];
  const WAYS = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W', NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW' };
  // How people write a street type, and how the county and the city both begin it.
  const TYPE = { ST: 'ST', STREET: 'ST', AV: 'AV', AVE: 'AV', AVENUE: 'AV', BLVD: 'BL', BOULEVARD: 'BL', HWY: 'HW', HIGHWAY: 'HW', RD: 'RD', ROAD: 'RD', DR: 'DR', DRIVE: 'DR', CT: 'CT', COURT: 'CT',
    TER: 'TE', TERR: 'TE', TERRACE: 'TE', PL: 'PL', PLACE: 'PL', LN: 'LN', LANE: 'LN', WAY: 'WA', CIR: 'CI', CIRCLE: 'CI', PKWY: 'PK', PARKWAY: 'PK',
    TRL: 'TRL', TRAIL: 'TRL', TRCE: 'TRC', TRACE: 'TRC', MNR: 'MN', MANOR: 'MN', MILE: 'MI', ISLE: 'IS', BND: 'BN', BEND: 'BN', PT: 'PT', POINT: 'PT', RUN: 'RUN', SQ: 'SQ', SQUARE: 'SQ', CSWY: 'CS', CAUSEWAY: 'CS' };
  // One highway, several names. State Road 7 is also US 441, US 1 is Federal Highway, and A1A is Ocean Drive or Ocean Boulevard.
  const LEAD = '(?:(?:US|STATE|SR|HWY|HIGHWAY|ROAD|RD|ROUTE|RT|FL|FLORIDA) )+';
  const HIGHWAYS = [
    [LEAD + '(?:7|441)', ['STATE ROAD 7', 'STATE RD 7', 'SR 7', 'US 441', 'US HWY 441', 'STATE ROAD 441']],
    [LEAD + '84', ['STATE ROAD 84', 'STATE RD 84', 'SR 84']],
    [LEAD + '27', ['US 27', 'US HWY 27', 'US HIGHWAY 27', 'US 27 HWY', 'STATE ROAD 27']],
    [LEAD + '1', ['FEDERAL', 'US 1', 'US HWY 1', 'US HIGHWAY 1']],
    ['(?:' + LEAD + ')?A1A', ['OCEAN', 'A1A', 'STATE ROAD A1A', 'STATE ROAD A-1-A', 'STATE RD A-1-A', 'SR A1A', 'FT LAUDERDALE BEACH', 'FORT LAUDERDALE BEACH', 'SEABREEZE']]
  ].map(([road, names]) => [RegExp('^' + road + '$'), names]);
  const compass = word => WAYS[word] || (/^(N|S|E|W|SW|SE|NE|NW)$/.test(word) ? word : '');
  const zip = p => String(p.SITUS_ZIP_CODE || '').slice(0, 5);
  const label = p => PARTS.map(k => p[k]).filter(Boolean).join(' ');
  function parse(input) {
    const v = String(input).toUpperCase().trim().split(',')[0].replace(/\./g, '').replace(/\bA-1-A\b/g, 'A1A').replace(/\b(US|SR)-?(?=\d)/g, '$1 ').replace(/\s*(#|\b(UNIT|APT|STE|SUITE)\b).*$/, '').replace(/(\d)(ST|TH|ND|RD)\b/g, '$1');
    const id = v.replace(/[-\s]/g, '');
    if (/^[0-9]{6}[A-Z0-9]{6}$/.test(id)) return { folio: id };
    if (!/^\d{1,6} [A-Z0-9 -]+$/.test(v)) return null;
    const [num, ...tokens] = v.split(/\s+/);
    const way = tokens.length > 1 ? compass(tokens[0]) : '';
    if (way) tokens.shift();
    // A direction can follow the street type: S Dixie Hwy E and S Dixie Hwy W are different roads.
    const post = tokens.length > 2 && TYPE[tokens.at(-2)] ? compass(tokens.at(-1)) : '';
    if (post) tokens.pop();
    let typed = tokens.join(' '), type = tokens.length > 1 ? TYPE[tokens.at(-1)] || '' : '';
    if (type) tokens.pop();
    if (!tokens.length) return null;
    const highway = HIGHWAYS.find(([road]) => road.test(typed) || road.test(tokens.join(' ')))?.[1];
    if (highway) type = '';
    // "15th Avenue" and "15th Street" are different places, so the type counts when the street is only a number.
    const name = highway ? highway[0] : tokens.join(' '), numbered = !highway && /^\d+$/.test(name), rest = [];
    const names = highway || [...new Set([name, name.replace(/^(FT|FORT) /, 'FORT '), name.replace(/^(FT|FORT) /, 'FT '), name.replace(/^(ST|SAINT) /, 'ST '), name.replace(/^(ST|SAINT) /, 'SAINT ')])];
    // The county leaves the direction off some highway addresses.
    if (way) rest.push(highway ? `(SITUS_STREET_DIRECTION='${way}' OR SITUS_STREET_DIRECTION IS NULL)` : `SITUS_STREET_DIRECTION='${way}'`);
    if (numbered) rest.push(`SITUS_STREET_NAME='${name}'`);
    else if (highway) rest.push(`(SITUS_STREET_NAME IN ('${names.join("','")}') OR SITUS_STREET_NAME LIKE '${name} (%')`);
    else rest.push(names.length > 1 ? `(${names.map(n => `SITUS_STREET_NAME LIKE '${n}%'`).join(' OR ')})` : `SITUS_STREET_NAME LIKE '${name}%'`);
    if (numbered && type) rest.push(`SITUS_STREET_TYPE LIKE '${type}%'`);
    return { where: [`SITUS_STREET_NUMBER='${num}'`, ...rest].join(' AND '), complete: name.length > 2 && !WAYS[name] || numbered, number: num, type, post, typed, names, rest,
      start: [num, way, name.replace(/^FT /, 'FORT ')].filter(Boolean).join(' ') + (type || numbered ? ' ' + type : '') };
  }
  // The rows that are the street someone typed, best reading first.
  function matching(rows, wanted) {
    // 1 Las Olas Circle isn't 1 Las Olas Blvd. A lot with no type on file still counts, and so does a name that includes the word.
    let list = rows.filter(p => !wanted.type || !p.SITUS_STREET_TYPE || p.SITUS_STREET_TYPE.startsWith(wanted.type) || String(p.SITUS_STREET_NAME).startsWith(wanted.typed));
    const narrow = test => { const some = list.filter(test); if (some.length) list = some; };
    if (wanted.type) narrow(p => wanted.names.includes(String(p.SITUS_STREET_NAME).replace(/ \(.*/, '')));
    if (wanted.post) narrow(p => p.SITUS_STREET_POST_DIR === wanted.post);
    return list;
  }
  async function query(where, geometry = true, more) {
    const options = { where, returnGeometry: geometry, returnDistinctValues: !geometry, outFields: [...PARTS, 'FOLIO', 'SITUS_ZIP_CODE'].join(','), outSR: 4326, f: 'geojson', resultRecordCount: geometry ? 100 : 12, ...more };
    const res = await fetch(SERVICE + '?' + new URLSearchParams(options), { signal: AbortSignal.timeout(11000), credentials: 'omit' });
    const response = await res.json();
    if (!res.ok || !response.features || geometry && (response.exceededTransferLimit || response.features.length >= 100)) throw Error('Parcel unavailable');
    return response.features;
  }
  // Up to five different street addresses. A tower's units share one.
  async function find(input) {
    const wanted = parse(input);
    if (!wanted) return [];
    const rows = (await query(wanted.folio ? `FOLIO='${wanted.folio}'` : wanted.where, false, { resultRecordCount: 60 })).map(f => f.properties), seen = new Map();
    for (const p of wanted.folio ? rows : matching(rows, wanted)) {
      const key = label(p) + '|' + zip(p);
      if (/^[A-Z0-9]{12}$/.test(p.FOLIO) && label(p) && !seen.has(key)) seen.set(key, { folio: p.FOLIO, address: label(p), zip: zip(p) });
    }
    if (seen.size || wanted.folio) return [...seen.values()].slice(0, 5);
    const spots = await Promise.resolve(globalThis.FloridaSignalClient?.addressSpots((...a) => fetch(...a), wanted.start)).catch(() => null);
    if (spots?.length) return spots.slice(0, 5);
    // No such number on the map: offer the closest one on the same block, and say so.
    if (wanted.number.length < 2) return [];
    const block = await query([`SITUS_STREET_NUMBER LIKE '${wanted.number.slice(0, -2)}__'`, ...wanted.rest].join(' AND '), false, { resultRecordCount: 400 });
    const lots = block.map(f => f.properties).filter(p => /^\d+$/.test(p.SITUS_STREET_NUMBER) && /^[A-Z0-9]{12}$/.test(p.FOLIO)), same = matching(lots, wanted);
    const near = (same.length ? same : lots)
      .sort((a, b) => Math.abs(a.SITUS_STREET_NUMBER - wanted.number) - Math.abs(b.SITUS_STREET_NUMBER - wanted.number))[0];
    return near ? [{ folio: near.FOLIO, address: label(near), zip: zip(near), nearest: true }] : [];
  }
  // The lot under a point, for buildings the county lists without a street address.
  async function lotAt({ lat, lon }) {
    const rows = await query('1=1', false, { geometry: lon + ',' + lat, geometryType: 'esriGeometryPoint', inSR: 4326, spatialRel: 'esriSpatialRelIntersects' });
    const folio = rows.map(f => f.properties.FOLIO).find(id => /^[A-Z0-9]{12}$/.test(id || ''));
    if (!folio) throw Error('No lot here');
    return folio;
  }
  async function locate(folio, spot) {
    if (Number.isFinite(spot?.lat)) return { lat: spot.lat, lon: spot.lon };
    const points = (await query(`FOLIO='${folio}'`)).flatMap(f => f.geometry ? f.geometry.coordinates.flat(f.geometry.type === 'MultiPolygon' ? 2 : 1) : []);
    if (!points.length) throw Error('No outline');
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    return { lat: (Math.min(...ys) + Math.max(...ys)) / 2, lon: (Math.min(...xs) + Math.max(...xs)) / 2 };
  }
  return Object.freeze({ parse, matching, query, find, locate, lotAt, label });
});
