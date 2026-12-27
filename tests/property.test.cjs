const test = require('node:test'), assert = require('node:assert/strict');
const P = require('../assets/site-20261129/property.js');
const day = s => Date.parse(s + 'T00:00:00Z');
const county = { SITUS_CITY: 'PL', SITUS_ZIP_CODE: 333223553, BEDS: 4, BATHS: 2, SALE_DATE_1: day('2024-02-28'), STAMP_AMOUNT_1: 5740, SALE1_QUAL_CODE: '01',
  SALE_DATE_2: day('2021-12-07'), STAMP_AMOUNT_2: 4375, SALE2_QUAL_CODE: '01', SALE_DATE_3: day('2015-11-29'), STAMP_AMOUNT_3: .7, SALE3_QUAL_CODE: '11' };
const state = { DOR_UC: '001', JV: 681920, ASMNT_YR: 2026, ACT_YR_BLT: 1989, TOT_LVG_AR: 2580, LND_SQFOOT: 20284, NO_RES_UNT: 1, SALE_PRC1: 0, SALE_YR1: 0, SALE_MO1: ' ', QUAL_CD1: ' ' };

test('a house reads as a sentence and four facts', () => {
  const d = P.describe(county, state);
  assert.equal(d.where, 'Plantation, FL 33322');
  assert.equal(d.about, 'Four-bedroom, two-bath house, built in 1989.');
  assert.deepEqual(d.facts, [['2026 county value', '$681,920'], ['Last sale on the 2026 roll', '$820,000', 'Feb. 2024'], ['Living area', '2,580 sq. ft.'], ['Lot', '0.47 acres', '20,284 sq. ft.']]);
  assert.deepEqual(d.sales.map(s => s.price), [820000, 625000]);
});
test('a family transfer or a $100 deed is never shown as a sale, and newer sales lead', () => {
  assert.deepEqual(P.sales(county, { SALE_PRC1: 100, SALE_YR1: 2026, SALE_MO1: '03', QUAL_CD1: '11', SALE_PRC2: 900000, SALE_YR2: 2025, SALE_MO2: '07', QUAL_CD2: '01' })[0], { price: 900000, year: 2025, month: 7 });
  assert.equal(P.sales({ SALE_DATE_1: day('2024-01-05'), STAMP_AMOUNT_1: 7000, SALE1_QUAL_CODE: '30' }, null).length, 0);
});
test('missing records leave facts out instead of printing zero', () => {
  const d = P.describe({ SITUS_CITY: 'FL', SITUS_ZIP_CODE: null, BEDS: 0, BATHS: 0 }, { DOR_UC: '000', JV: 0, TOT_LVG_AR: 0, LND_SQFOOT: 7500, ACT_YR_BLT: 0 });
  assert.equal(d.about, 'Vacant residential lot.'); assert.deepEqual(d.facts, [['Lot', '7,500 sq. ft.', '']]); assert.equal(d.where, 'Fort Lauderdale, FL');
  assert.deepEqual(P.describe(county, null).facts, [['Last sale before Oct. 2024', '$820,000', 'Feb. 2024']]);
  assert.doesNotMatch(JSON.stringify(P.describe({}, {})), /NaN|undefined|null/);
});
test('a condo building is counted, not priced as one lot', () => {
  const unit = (JV, sale) => ({ DOR_UC: '004', JV, ASMNT_YR: 2026, ACT_YR_BLT: 2005, SALE_PRC1: sale, SALE_YR1: 2025, SALE_MO1: '05', QUAL_CD1: '01' });
  const d = P.describe({ SITUS_CITY: null, SITUS_ZIP_CODE: null }, null, [{ ...unit(500000, 0), PHY_CITY: 'FORT LAUDERDALE', PHY_ZIPCD: 33305 }, unit(700000, 640000), unit(600000, 0)]);
  assert.equal(d.about, 'Condo building built in 2005.'); assert.equal(d.where, 'Fort Lauderdale, FL 33305');
  assert.deepEqual(d.facts, [['Homes', '3'], ['2026 county value', '$600,000', 'median home'], ['Sold since 2025', '1', '']]);
});
test('addresses read the way people write them', () => {
  for (const [raw, nice] of [['10500 NW 18 CT', '10500 NW 18th Court'], ['1500 E LAS OLAS BLVD', '1500 E Las Olas Boulevard'], ['1000 S DIXIE HWY E', '1000 S Dixie Highway E'], ['1210 HILLSBORO MILE', '1210 Hillsboro Mile'], ['5100 N STATE ROAD 7', '5100 N State Road 7'], ['1 SW 3 AVE', '1 SW 3rd Avenue'], ['200 SE 11 TER', '200 SE 11th Terrace'], ['100 ST ANDREWS RD', '100 St Andrews Road']]) assert.equal(P.pretty(raw), nice);
});
test('no owner, exemption or mailing field is ever requested', () => {
  assert.doesNotMatch(require('node:fs').readFileSync(require.resolve('../assets/site-20261129/property.js'), 'utf8').replace(/^\/\/.*$/gm, ''), /OWN_|NAME_LINE|HMSTD|HOMESTEAD|EXEMPT|ADDRESS_LINE|WIDOW|BLIND|SENIOR/);
});
