const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const R = require('../assets/site-20261129/records.js'), C = require('../assets/site-20261129/client.js');

test('the record list uses the same types of work as the daily count', () => {
  const py = fs.readFileSync(path.join(__dirname, '../publication-client/research_data.py'), 'utf8');
  for (const [layer, types] of Object.entries(R.TYPES)) for (const type of types) {
    const line = py.split('\n').find(l => l.includes(`'${type}'`) || l.includes(`"${type}"`));
    assert.ok(line, type); assert.ok(line.includes(layer), type + ' belongs to ' + layer);
  }
});
test('one application with a temporary and a final number counts once', () => {
  const r = (number, date) => ({ number, date, layer: 'build', address: '1 A ST', lat: 1, lon: 1 });
  assert.equal(R.once([r('BLD-GEN-26120001', '2026-12-02'), r('BLD-CNC-26120001', '2026-12-01')]).length, 1);
  assert.equal(R.once([r('BLD-GEN-26120001', '2026-12-02'), r('BLD-GEN-26120002', '2026-12-02')]).length, 2);
});
test('homeowner names stay out of the descriptions', () => {
  assert.equal(R.note('JANE EXAMPLE REPLACE 2 DOORS W/IMPACT'), 'REPLACE 2 DOORS W/IMPACT');
  assert.equal(R.note('Jane Example'), '');
  assert.equal(R.note('Replace 1 door with impact'), 'Replace 1 door with impact');
  assert.equal(R.note('908 NE 17 TER - NEW DUPLEX UNIT'), '908 NE 17 TER - NEW DUPLEX UNIT');
});
test('a market choice travels in the signup source and nothing else changes', () => {
  const base = { email: 'reader@example.test', zip: '33301', interests: ['development'] };
  assert.equal(C.signupPayload(base).source, 'florida-lede-public-20261129');
  assert.equal(C.signupPayload({ ...base, next: 'tampa-bay' }).source, 'florida-lede-public-20261129-next-tampa-bay');
  assert.equal(C.signupPayload({ ...base, next: 'atlantis' }).source, 'florida-lede-public-20261129');
  assert.deepEqual(C.eventPayload('coverage_request', { section: 'orlando', email: 'x' }).properties, { device: 'desktop', source: 'public-site-20261129', section: 'orlando' });
});
test('the public site never asks for an owner or an applicant by name', () => {
  for (const f of ['app.js', 'signals.js', ...fs.readdirSync(path.join(__dirname, '../assets/site-20261129')).filter(f => f.endsWith('.js')).map(f => 'assets/site-20261129/' + f)]) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /owner_name|applicant_name|resolved_owner|gis_owner|mailing_address/, f);
});
test('without the member file, the list stops at the five newest', () => {
  assert.equal(R.pro, null); assert.equal(R.FREE, 5);
});
