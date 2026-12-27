// Plain facts about one Broward property. Values, size and sales since 2025 come from Florida's property tax file.
// Bedrooms, bathrooms and earlier sales come from the county file behind the lot lines, which stops in September 2024.
// Owner names, exemptions and mailing addresses are never requested.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FloridaSignalProperty = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const COUNTY = 'https://services.arcgis.com/JMAJrTsHNLrSsWf5/arcgis/rest/services/PARCEL_POLY_BCPA_TAXROLL/FeatureServer/0/query';
  const STATE = 'https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0/query';
  const COUNTY_FIELDS = 'SITUS_CITY,SITUS_ZIP_CODE,BEDS,BATHS,' + [1, 2, 3, 4, 5].map(n => `SALE_DATE_${n},STAMP_AMOUNT_${n},SALE${n}_QUAL_CODE`).join(',');
  const STATE_FIELDS = 'PHY_ADDR1,PHY_CITY,PHY_ZIPCD,DOR_UC,JV,ASMNT_YR,ACT_YR_BLT,TOT_LVG_AR,LND_SQFOOT,NO_RES_UNT,SALE_PRC1,SALE_YR1,SALE_MO1,QUAL_CD1,SALE_PRC2,SALE_YR2,SALE_MO2,QUAL_CD2';
  const CITIES = { FL: 'Fort Lauderdale', HW: 'Hollywood', PI: 'Pembroke Pines', MM: 'Miramar', CS: 'Coral Springs', DV: 'Davie', PB: 'Pompano Beach', PL: 'Plantation', SU: 'Sunrise', DB: 'Deerfield Beach', TM: 'Tamarac', WS: 'Weston', MG: 'Margate', OP: 'Oakland Park', LH: 'Lauderhill', PA: 'Parkland', CY: 'Cooper City', CK: 'Coconut Creek', DN: 'Dania Beach', NL: 'North Lauderdale', HA: 'Hallandale Beach', LL: 'Lauderdale Lakes', BC: 'Unincorporated Broward', WP: 'West Park', LP: 'Lighthouse Point', WM: 'Wilton Manors', SW: 'Southwest Ranches', LS: 'Lauderdale-by-the-Sea', PK: 'Pembroke Park', HB: 'Hillsboro Beach', SL: 'Sea Ranch Lakes', LZ: 'Lazy Lake' };
  // Florida Department of Revenue land use codes.
  const USES = { '000': 'vacant residential lot', '001': 'house', '002': 'mobile home', '003': 'apartment building', '004': 'condo', '005': 'co-op', '006': 'retirement home', '008': 'small apartment building', '010': 'vacant commercial lot', '011': 'store', '012': 'mixed-use building', '013': 'department store', '014': 'supermarket', '015': 'regional shopping center', '016': 'shopping center', '017': 'one-story office building', '018': 'office building', '019': 'professional building', '020': 'transportation terminal', '021': 'restaurant', '022': 'drive-in restaurant', '023': 'bank', '026': 'service station', '027': 'auto sales or repair property', '028': 'parking lot or mobile home park', '030': 'florist or greenhouse', '032': 'theater', '033': 'nightclub or bar', '034': 'recreation facility', '038': 'golf course', '039': 'hotel or motel', '040': 'vacant industrial lot', '041': 'light industrial building', '042': 'heavy industrial property', '048': 'warehouse', '049': 'open storage lot', '071': 'church', '072': 'private school', '073': 'private hospital', '074': 'home for the aged', '076': 'cemetery or funeral home', '082': 'park or recreation land', '083': 'public school', '084': 'college', '085': 'hospital', '086': 'county property', '087': 'state property', '088': 'federal property', '089': 'city property', '091': 'utility property' };
  const HOMES = ['001', '002', '004', '005'];
  const WORDS = { ST: 'Street', AVE: 'Avenue', BLVD: 'Boulevard', HWY: 'Highway', RD: 'Road', DR: 'Drive', CT: 'Court', TER: 'Terrace', TERR: 'Terrace', PL: 'Place', LN: 'Lane', WAY: 'Way', CIR: 'Circle', PKWY: 'Parkway', PKY: 'Parkway', TRL: 'Trail', TRCE: 'Trace', MNR: 'Manor', PT: 'Point', SQ: 'Square', CSWY: 'Causeway', BND: 'Bend' };
  const COUNT = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const MONTHS = ['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
  const number = value => Number(value).toLocaleString('en-US'), money = value => '$' + number(Math.round(value));
  const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  // "10500 NW 18 CT" reads 10500 NW 18th Court.
  function pretty(address) {
    const words = String(address || '').trim().split(/\s+/);
    return words.map((word, i) => {
      if (/^(N|S|E|W|NE|NW|SE|SW|US|SR|A1A)$/.test(word)) return word;
      if (i && WORDS[word] && (i === words.length - 1 || /^[NSEW]$/.test(words[i + 1]))) return WORDS[word];
      if (/^\d+$/.test(word)) return i && (WORDS[words[i + 1]]) && !/^(ROAD|RD|US|SR|HWY)$/.test(words[i - 1]) ? ordinal(+word) : word;
      return word.toLowerCase().replace(/(^|[^a-z0-9’'])([a-z])/g, (all, before, letter) => before + letter.toUpperCase());
    }).join(' ').replace(/^(\d+) (.*)\bMc([a-z])/, (all, n, rest, c) => `${n} ${rest}Mc${c.toUpperCase()}`);
  }
  // A deed's tax is 70 cents per $100 of price in Broward. Only sales the appraiser marks as ordinary market sales count.
  function sales(county, state) {
    const out = [];
    for (const n of [1, 2]) {
      const price = +state?.['SALE_PRC' + n], year = +state?.['SALE_YR' + n], month = parseInt(state?.['SALE_MO' + n], 10);
      if (/^0[12]$/.test(state?.['QUAL_CD' + n]) && price >= 1000 && year >= 2025 && month >= 1 && month <= 12) out.push({ price, year, month });
    }
    for (const n of [1, 2, 3, 4, 5]) {
      const at = county?.['SALE_DATE_' + n], price = Math.round(county?.['STAMP_AMOUNT_' + n] / .007 / 100) * 100;
      if (county?.[`SALE${n}_QUAL_CODE`] !== '01' || !Number.isFinite(at) || !(price >= 1000)) continue;
      const day = new Date(at), year = day.getUTCFullYear();
      if (year < 2025) out.push({ price, year, month: day.getUTCMonth() + 1 });
    }
    return out.sort((a, b) => b.year - a.year || b.month - a.month);
  }
  const when = sale => `${MONTHS[sale.month - 1]} ${sale.year}`;
  const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  function describe(county, state, units) {
    // The county leaves the city off a condo building's own lot. Its homes have it.
    const filed = state || units?.[0], named = Object.values(CITIES).find(c => c.toUpperCase().replace(/-/g, ' ') === String(filed?.PHY_CITY || '').toUpperCase().replace(/-/g, ' ').trim());
    const city = CITIES[county?.SITUS_CITY] || named || '', zip = String(county?.SITUS_ZIP_CODE || filed?.PHY_ZIPCD || '').slice(0, 5), use = state?.DOR_UC;
    const where = [city === 'Unincorporated Broward' ? city : city && city + ', FL', /^3\d{4}$/.test(zip) ? zip : ''].filter(Boolean).join(' ');
    const facts = [], built = +state?.ACT_YR_BLT > 1800 ? +state.ACT_YR_BLT : 0;
    if (units?.length) {
      const values = units.map(u => +u.JV).filter(v => v > 0), sold = units.flatMap(u => sales(null, u)), year = +units[0].ACT_YR_BLT;
      facts.push(['Homes', number(units.length)]);
      if (values.length) facts.push([`${units[0].ASMNT_YR} county value`, money(median(values)), 'median home']);
      if (sold.length) facts.push(['Sold since 2025', number(sold.length), sold.length > 4 ? money(median(sold.map(s => s.price))) + ' median' : '']);
      return { city, where, about: `Condo building${year > 1800 ? ' built in ' + year : ''}.`, facts, sales: [] };
    }
    const history = sales(county, state), beds = +county?.BEDS, baths = +county?.BATHS, homes = +state?.NO_RES_UNT, name = USES[use];
    let about = '';
    if (name) {
      const rooms = HOMES.includes(use) && beds >= 1 && beds < 10 ? COUNT[beds] + '-bedroom' + (baths >= 1 && baths < 10 ? ', ' + (COUNT[baths] || baths) + '-bath' : '') + ' ' : '';
      about = rooms + name;
      if (/^00[38]$/.test(use) && homes > 1) about += ` with ${number(homes)} homes`;
      about = about[0].toUpperCase() + about.slice(1) + (built ? (rooms || /with/.test(about) ? ',' : '') + ' built in ' + built : '') + '.';
    }
    if (+state?.JV > 0) facts.push([`${state.ASMNT_YR} county value`, money(state.JV)]);
    // The tax roll runs months behind the courthouse, so a sale is always tied to the record it came from.
    if (history.length) facts.push([state ? `Last sale on the ${state.ASMNT_YR} roll` : 'Last sale before Oct. 2024', money(history[0].price), when(history[0])]);
    if (+state?.TOT_LVG_AR > 0) facts.push([HOMES.includes(use) ? 'Living area' : 'Building', number(state.TOT_LVG_AR) + ' sq. ft.']);
    const lot = +state?.LND_SQFOOT;
    if (lot > 0 && !/^00[45]$/.test(use)) facts.push(['Lot', lot >= 10890 ? (lot / 43560).toFixed(lot >= 435600 ? 0 : 2) + ' acres' : number(lot) + ' sq. ft.', lot >= 10890 && lot < 435600 ? number(lot) + ' sq. ft.' : '']);
    return { city, where, about, facts, sales: history };
  }
  async function ask(url, where, outFields, extra = {}) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12000);
    try {
      const response = await fetch(url + '?' + new URLSearchParams({ where, outFields, returnGeometry: 'false', f: 'json', ...extra }), { signal: stop.signal });
      const body = await response.json();
      if (!response.ok || body.error || !Array.isArray(body.features)) throw Error('Property record unavailable');
      return { rows: body.features.map(f => f.attributes), more: !!body.exceededTransferLimit };
    } finally { clearTimeout(timer); }
  }
  // Either source can fail without hiding the other. `address` is the county's own spelling, such as 2001 N OCEAN BLVD.
  async function lookup(folio, address) {
    if (!/^[A-Z0-9]{12}$/.test(folio)) throw Error('Folio unreadable');
    const tower = folio.endsWith('0000');
    const [county, state] = await Promise.allSettled([
      ask(COUNTY, `FOLIO='${folio}'`, COUNTY_FIELDS),
      tower ? ask(STATE, `PARCEL_ID LIKE '${folio.slice(0, 8)}%'`, STATE_FIELDS, { resultRecordCount: 2000 }) : ask(STATE, `PARCEL_ID='${folio}'`, STATE_FIELDS)
    ]);
    const lot = county.value?.rows[0], rows = state.value?.rows || [];
    if (!lot && !rows.length) throw Error('Property record unavailable');
    const units = tower && !state.value?.more ? rows.filter(r => r.DOR_UC === '004' && +r.TOT_LVG_AR > 0 && r.PHY_ADDR1 === address) : [];
    return { ...describe(lot, tower ? null : rows[0], units), partial: state.status === 'rejected' };
  }
  return Object.freeze({ lookup, describe, sales, pretty, when, money, CITIES });
});
