const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const R = require('../assets/site-20261129/research-data.js');
const live = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/site-20261129/research-data.json'), 'utf8'));
// Ten weeks of made-up counts with known answers. Never shipped.
function sample(gaps = {}) {
  const areas = Array.from({ length: 86 }, (_, i) => 'Area ' + i), days = 140;
  const applications = [];
  for (let d = 0; d < days; d++) { if (d % 2 === 0) applications.push([d, 0, d, 3]); if (d % 10 === 0) applications.push([d, 1, d, 3, 4]); }
  applications.push([139, 0, -1]);
  return { version: 1, from: '2026-05-01', through: '2026-09-17', layers: ['build', 'demo'], areas, gaps, filings: Array(days).fill(10), mapped: Array(days).fill(8), applications };
}
test('counts applications, addresses and areas inside inclusive dates', () => {
  const d = R.check(sample()), w = R.window(d, 30);
  assert.deepEqual(w, { start: '2026-08-19', end: '2026-09-17', days: 30 });
  const t = R.tally(d, 'build', w.start, w.end);
  assert.equal(t.applications, 16); assert.equal(t.addresses, 15); assert.equal(t.areas[3], 15);
  assert.equal(R.both(d, 'build', 'demo', w.start, w.end).areas[3], 3);
  assert.equal(R.filings(d, w.start, w.end), 300); assert.equal(R.filings(d, w.start, w.end, 'mapped'), 240);
});
test('compares equal lengths and holds back a change it cannot support', () => {
  const d = R.check(sample()), count = l => (a, b) => R.tally(d, l, a, b).applications;
  const month = R.compare(d, 'build', '2026-08-19', '2026-09-17', count('build'));
  assert.deepEqual([month.from, month.to, month.before], ['2026-07-20', '2026-08-18', 15]);
  assert.equal(month.percent, null, 'fewer than 20 before is never a percentage');
  assert.match(R.sentence(month, 30), /too small to call a trend/);
  const long = R.compare(d, 'build', '2026-05-15', '2026-09-17', count('build'));
  assert.equal(long.reason, 'early'); assert.equal(long.before, null); assert.match(R.sentence(long, 126), /No fair comparison/);
  const gappy = R.check(sample({ build: [['2026-08-01', '2026-08-05']] }));
  const held = R.compare(gappy, 'build', '2026-08-19', '2026-09-17', (a, b) => R.tally(gappy, 'build', a, b).applications);
  assert.equal(held.reason, 'gap'); assert.equal(held.percent, undefined); assert.doesNotMatch(R.sentence(held, 30), /%|[Uu]p|[Dd]own/);
  const zero = R.compare({ ...d, applications: [] }, 'build', '2026-08-19', '2026-09-17', () => 0);
  assert.equal(R.sentence(zero, 30), 'The same as the 30 days before (July 20 – Aug. 18, 2026).');
});
test('says about the same under 10 percent and gives both numbers otherwise', () => {
  const base = { from: '2026-07-01', to: '2026-07-30', reason: null };
  assert.match(R.sentence({ ...base, now: 105, before: 100, change: 5, percent: 5 }, 30), /^About the same/);
  assert.match(R.sentence({ ...base, now: 150, before: 100, change: 50, percent: 50 }, 30), /^Up 50% from 100/);
});
test('refuses dates outside the file and unreadable files', () => {
  const d = R.check(sample());
  for (const bad of ['2026-04-01_2026-06-01', '2026-06-02_2026-06-01', '2026-06-01_2026-12-31', '2026-02-30_2026-06-01', 'x']) assert.equal(R.window(d, bad), null);
  assert.deepEqual(R.window(d, '2026-06-01_2026-06-07'), { start: '2026-06-01', end: '2026-06-07', days: 7 });
  assert.throws(() => R.check({ ...sample(), filings: [1] })); assert.throws(() => R.check(null));
});
test('the checked-in file is whole and carries no address, name or permit number', () => {
  R.check(live);
  for (const row of live.applications) assert.ok(row.every(Number.isInteger) && row[0] >= 0 && row[0] < live.filings.length && row[1] < live.layers.length);
  live.filings.forEach((n, i) => assert.ok(live.mapped[i] <= n));
  assert.doesNotMatch(JSON.stringify({ ...live, areas: [] }), /BLD-|[A-Z]{2,} (AVE|ST|BLVD)/);
});
test('the page and the shared findings file reach the same counts, leaders and wording', () => {
  const run = `import sys,json;from datetime import datetime,timezone
sys.path.insert(0,'publication-client');import findings as F,research_data as D
data=json.load(open(D.FILE));print(json.dumps([F.applications(data,k,d) for d in F.PERIODS for k in F.WORK]+[F.rebuilds(data)]))`;
  const made = JSON.parse(require('node:child_process').execFileSync('python3', ['-c', run], { cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 1 << 24 }));
  assert.equal(made.length, 41);
  for (const f of made.slice(0, 40)) {
    const layer = f.id.split('.')[1], w = R.window(live, f.days), t = R.tally(live, layer, w.start, w.end);
    const c = R.compare(live, layer, w.start, w.end, (a, b) => R.tally(live, layer, a, b).applications);
    assert.deepEqual([w.start, w.end, t.applications, t.addresses], [f.from, f.through, f.applications, f.addresses], f.id);
    assert.equal(R.sentence(c, f.days), f.change, f.id);
    assert.equal(c.percent ?? null, f.change_percent, f.id);
    const top = Math.max(...t.areas);
    assert.deepEqual([top, t.areas.filter(n => n === top && n).length], [f.leader_addresses, f.leaders.length], f.id);
  }
  const both = made[40], w = R.window(live, 90), pair = R.both(live, 'build', 'demo', w.start, w.end);
  assert.deepEqual([pair.addresses, Math.max(...pair.areas)], [both.addresses, both.leader_addresses]);
});
