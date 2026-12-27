// Finds any Broward property by address or folio in the county's parcel service. Used by Property lookup and What's nearby.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FloridaSignalAddress = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const SERVICE = 'https://services.arcgis.com/JMAJrTsHNLrSsWf5/arcgis/rest/services/PARCEL_POLY_BCPA_TAXROLL/FeatureServer/0/query';
  const PARTS = ['SITUS_STREET_NUMBER', 'SITUS_STREET_DIRECTION', 'SITUS_STREET_NAME', 'SITUS_STREET_TYPE'];
  const WAYS = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W', NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW' };
  // How people write a street type, and how the county and the city both begin it.
  const TYPE = { ST: 'ST', STREET: 'ST', AV: 'AV', AVE: 'AV', AVENUE: 'AV', BLVD: 'BL', BOULEVARD: 'BL', HWY: 'HW', HIGHWAY: 'HW', RD: 'RD', ROAD: 'RD', DR: 'DR', DRIVE: 'DR', CT: 'CT', COURT: 'CT',
    TER: 'TE', TERR: 'TE', TERRACE: 'TE', PL: 'PL', PLACE: 'PL', LN: 'LN', LANE: 'LN', WAY: 'WA', CIR: 'CI', CIRCLE: 'CI', PKWY: 'PK', PARKWAY: 'PK' };
  const zip = p => String(p.SITUS_ZIP_CODE || '').slice(0, 5);
  const label = p => PARTS.map(k => p[k]).filter(Boolean).join(' ');
  function parse(input) {
    const v = String(input).toUpperCase().trim().split(',')[0].replace(/\./g, '').replace(/\s*(#|\b(UNIT|APT|STE|SUITE)\b).*$/, '').replace(/(\d)(ST|TH|ND|RD)\b/g, '$1');
    const id = v.replace(/[-\s]/g, '');
    if (/^[0-9]{6}[A-Z0-9]{6}$/.test(id)) return { folio: id };
    if (!/^\d{1,6} [A-Z0-9 -]+$/.test(v)) return null;
    const [num, ...tokens] = v.split(/\s+/);
    const first = WAYS[tokens[0]] || tokens[0], way = tokens.length > 1 && /^(N|S|E|W|SW|SE|NE|NW)$/.test(first) ? first : '';
    if (way) tokens.shift();
    const type = tokens.length > 1 ? TYPE[tokens.at(-1)] || '' : '';
    if (type) tokens.pop();
    if (!tokens.length) return null;
    // "15th Avenue" and "15th Street" are different places, so the type counts when the street is only a number.
    const name = tokens.join(' '), numbered = /^\d+$/.test(name), rest = [];
    if (way) rest.push(`SITUS_STREET_DIRECTION='${way}'`);
    rest.push(numbered ? `SITUS_STREET_NAME='${name}'` : `SITUS_STREET_NAME LIKE '${name}%'`);
    if (numbered && type) rest.push(`SITUS_STREET_TYPE LIKE '${type}%'`);
    return { where: [`SITUS_STREET_NUMBER='${num}'`, ...rest].join(' AND '), complete: name.length > 2 && !WAYS[name] || numbered, number: num, type, rest,
      start: [num, way, name].filter(Boolean).join(' ') + (type || numbered ? ' ' + type : '') };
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
    const rows = await query(wanted.folio ? `FOLIO='${wanted.folio}'` : wanted.where, false), seen = new Map();
    for (const { properties: p } of rows) {
      // 1 Las Olas Circle isn't 1 Las Olas Blvd. A lot with no type on file still counts.
      if (wanted.type && p.SITUS_STREET_TYPE && !p.SITUS_STREET_TYPE.startsWith(wanted.type)) continue;
      const key = label(p) + '|' + zip(p);
      if (/^[A-Z0-9]{12}$/.test(p.FOLIO) && label(p) && !seen.has(key)) seen.set(key, { folio: p.FOLIO, address: label(p), zip: zip(p) });
    }
    if (seen.size || wanted.folio) return [...seen.values()].slice(0, 5);
    const spots = await Promise.resolve(globalThis.FloridaSignalClient?.addressSpots((...a) => fetch(...a), wanted.start)).catch(() => null);
    if (spots?.length) return spots.slice(0, 5);
    // No such number on the map: offer the closest one on the same block, and say so.
    if (wanted.number.length < 2) return [];
    const block = await query([`SITUS_STREET_NUMBER LIKE '${wanted.number.slice(0, -2)}__'`, ...wanted.rest].join(' AND '), false, { resultRecordCount: 400 });
    const near = block.map(f => f.properties).filter(p => /^\d+$/.test(p.SITUS_STREET_NUMBER) && /^[A-Z0-9]{12}$/.test(p.FOLIO))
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
  return Object.freeze({ parse, query, find, locate, lotAt, label });
});
