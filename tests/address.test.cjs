const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const A = require('../assets/site-20261129/address.js'), R = require('../assets/site-20261129/road-names.js');
const read = name => JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/site-20261129', name + '.json'), 'utf8'));
test('reads addresses the way people type them', () => {
  const where = s => A.parse(s)?.where;
  assert.equal(where('1500 E. Las Olas Blvd., Fort Lauderdale'), "SITUS_STREET_NUMBER='1500' AND SITUS_STREET_DIRECTION='E' AND SITUS_STREET_NAME LIKE 'LAS OLAS%'");
  assert.equal(where('1500 east las olas boulevard'), where('1500 E Las Olas Blvd'));
  assert.equal(where('1769 SW 29th Avenue #4'), "SITUS_STREET_NUMBER='1769' AND SITUS_STREET_DIRECTION='SW' AND SITUS_STREET_NAME='29' AND SITUS_STREET_TYPE LIKE 'AV%'");
  assert.equal(where('1769 southwest 29 ave'), where('1769 SW 29th Avenue #4'));
  assert.deepEqual(A.parse('5042-17-10-0130'), { folio: '504217100130' });
  assert.equal(A.parse('2001 N. Ocean Blvd').start, '2001 N OCEAN BL');
  assert.equal(A.parse('1 Las Olas Circle').start, '1 LAS OLAS CI');
  assert.equal(A.parse('1900 NE 15th Court').where, "SITUS_STREET_NUMBER='1900' AND SITUS_STREET_DIRECTION='NE' AND SITUS_STREET_NAME='15' AND SITUS_STREET_TYPE LIKE 'CT%'");
  for (const bad of ['Las Olas', '222', "1 X'; DROP", '']) assert.equal(A.parse(bad), null, bad);
  assert.equal(A.parse('12 NE').complete, false);
});
test('knows the county’s other names for a road', () => {
  const p = A.parse, same = (a, b) => assert.equal(p(a).where, p(b).where, a);
  same('5100 US 441', '5100 State Road 7'); same('5100 N SR-7', '5100 N Hwy 441'); same('6000 US-1', '6000 US Highway 1'); same('3555 S A1A', '3555 S State Road A-1-A');
  assert.match(p('6000 US 1').where, /IN \('FEDERAL','US 1'/);
  assert.match(p('6000 N Federal Hwy').where, /LIKE 'FEDERAL%'/);
  assert.equal(p('7 Highland Dr').names[0], 'HIGHLAND');
  assert.equal(p('1210 Hillsboro Mile').type, 'MI');
  assert.deepEqual([p('347 N New River Drive East').post, p('347 N New River Drive East').names[0]], ['E', 'NEW RIVER']);
  assert.equal(p('100 Key West').post, '');
  assert.match(p('101 S Ft Lauderdale Beach Blvd').where, /'FORT LAUDERDALE BEACH%'/);
});
test('keeps different streets apart', () => {
  const row = (n, name, type, post, dir) => ({ SITUS_STREET_NUMBER: n, SITUS_STREET_DIRECTION: dir, SITUS_STREET_NAME: name, SITUS_STREET_TYPE: type, SITUS_STREET_POST_DIR: post });
  const pick = (typed, rows) => A.matching(rows, A.parse(typed)).map(A.label);
  const dixie = [row('1000', 'DIXIE', 'HWY', 'E', 'S'), row('1000', 'DIXIE', 'HWY', 'W', 'S')];
  assert.deepEqual(pick('1000 S Dixie Hwy W', dixie), ['1000 S DIXIE HWY W']);
  assert.deepEqual(pick('1000 S Dixie Hwy', dixie), ['1000 S DIXIE HWY E', '1000 S DIXIE HWY W']);
  assert.deepEqual(pick('1 Las Olas Circle', [row('1', 'LAS OLAS', 'BLVD')]), []);
  assert.deepEqual(pick('100 Ocean Dr', [row('100', 'OCEAN MIST', 'DR'), row('100', 'OCEAN (A-1-A)', 'DR')]), ['100 OCEAN (A-1-A) DR']);
  assert.deepEqual(pick('12 Kings Point', [row('12', 'KINGS POINT', 'DR'), row('12', 'KINGS', 'RD')]), ['12 KINGS POINT DR']);
});
test('road files unpack to real places in Broward', () => {
  const roads = R.unpack(read('road-names')), lines = R.unpackLines(read('road-lines'));
  assert.ok(roads.length > 5000 && lines.length > 20000);
  for (const [lon, lat] of [...roads.flatMap(r => r.points), ...lines.flat()]) assert.ok(lon > -80.9 && lon < -80 && lat > 25.94 && lat < 26.36);
  assert.ok(roads[0].kind === 0 && !roads.some(r => /^State (Hwy|Rd)|SR 9$/.test(r.name)));
  const box = [-80.136, 26.112, -80.12, 26.127], place = (x, y) => [(x - box[0]) / .016 * 400, (box[3] - y) / .015 * 400];
  const got = R.choose(roads, { box, place, width: 400, height: 400, size: 11 }).map(r => r.name);
  assert.ok(got.includes('E Las Olas Blvd') && got.includes('E Broward Blvd'), got.join());
});
