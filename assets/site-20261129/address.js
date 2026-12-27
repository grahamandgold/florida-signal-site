// Finds any Broward property by address or folio in the county's parcel service. Used by Property lookup and What's nearby.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FloridaSignalAddress = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const SERVICE = 'https://services.arcgis.com/JMAJrTsHNLrSsWf5/arcgis/rest/services/PARCEL_POLY_BCPA_TAXROLL/FeatureServer/0/query';
  const PARTS = ['SITUS_STREET_NUMBER', 'SITUS_STREET_DIRECTION', 'SITUS_STREET_NAME', 'SITUS_STREET_TYPE'];
  const WAYS = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W', NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW' };
  const TYPE = /^(ST|STREET|AV|AVE|AVENUE|BLVD|BOULEVARD|HWY|HIGHWAY|RD|ROAD|DR|DRIVE|CT|COURT|TER|TERRACE|PL|PLACE|LN|LANE|WAY)$/;
  const label = p => PARTS.map(k => p[k]).filter(Boolean).join(' ');
  function parse(input) {
    const v = String(input).toUpperCase().trim().split(',')[0].replace(/\./g, '').replace(/\s*(#|\b(UNIT|APT|STE|SUITE)\b).*$/, '').replace(/(\d)(ST|TH|ND|RD)\b/g, '$1');
    const id = v.replace(/[-\s]/g, '');
    if (/^[0-9]{6}[A-Z0-9]{6}$/.test(id)) return { folio: id };
    if (!/^\d{1,6} [A-Z0-9 -]+$/.test(v)) return null;
    const [num, ...tokens] = v.split(/\s+/);
    const clauses = [`SITUS_STREET_NUMBER='${num}'`], way = tokens.length > 1 && (WAYS[tokens[0]] || tokens[0]);
    if (/^(N|S|E|W|SW|SE|NE|NW)$/.test(way || '')) { clauses.push(`SITUS_STREET_DIRECTION='${way}'`); tokens.shift(); }
    // "15th Avenue" and "15th Street" are different places, so the type stays when the street is only a number.
    const type = tokens.length > 1 && TYPE.test(tokens.at(-1)) ? tokens.pop() : '';
    if (!tokens.length) return null;
    const name = tokens.join(' '), numbered = /^\d+$/.test(name);
    clauses.push(numbered ? `SITUS_STREET_NAME='${name}'` : `SITUS_STREET_NAME LIKE '${name}%'`);
    if (numbered && /^(ST|STREET|AVE|AVENUE|AV|CT|COURT|TER|TERRACE|PL|PLACE)$/.test(type)) clauses.push(`SITUS_STREET_TYPE LIKE '${type.slice(0, 2)}%'`);
    return { where: clauses.join(' AND '), complete: name.length > 2 || numbered };
  }
  async function query(where, geometry = true) {
    const options = { where, returnGeometry: geometry, returnDistinctValues: !geometry, outFields: [...PARTS, 'FOLIO', 'SITUS_ZIP_CODE'].join(','), outSR: 4326, f: 'geojson', resultRecordCount: geometry ? 100 : 12 };
    const res = await fetch(SERVICE + '?' + new URLSearchParams(options), { signal: AbortSignal.timeout(11000), credentials: 'omit' });
    const response = await res.json();
    if (!res.ok || !response.features || geometry && (response.exceededTransferLimit || response.features.length >= 100)) throw Error('Parcel unavailable');
    return response.features;
  }
  // Up to five different street addresses. A tower's units share one.
  async function find(input) {
    const wanted = parse(input);
    if (!wanted) return [];
    const rows = await query(wanted.folio ? `FOLIO='${wanted.folio}'` : wanted.where, false), seen = new Map();
    for (const { properties: p } of rows) {
      const key = label(p) + '|' + (p.SITUS_ZIP_CODE || '');
      if (/^[A-Z0-9]{12}$/.test(p.FOLIO) && label(p) && !seen.has(key)) seen.set(key, { folio: p.FOLIO, address: label(p), zip: p.SITUS_ZIP_CODE || '' });
    }
    return [...seen.values()].slice(0, 5);
  }
  async function locate(folio) {
    const points = (await query(`FOLIO='${folio}'`)).flatMap(f => f.geometry ? f.geometry.coordinates.flat(f.geometry.type === 'MultiPolygon' ? 2 : 1) : []);
    if (!points.length) throw Error('No outline');
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    return { lat: (Math.min(...ys) + Math.max(...ys)) / 2, lon: (Math.min(...xs) + Math.max(...xs)) / 2 };
  }
  return Object.freeze({ parse, query, find, locate, label });
});
