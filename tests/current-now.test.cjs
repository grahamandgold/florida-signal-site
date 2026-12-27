const {test}=require('node:test');
const assert=require('node:assert/strict');
const N=require('../assets/site-20261129/current-now.js');
const now=Date.parse('2026-11-30T22:00:00Z');
test('story timestamps use calendar dates without elapsed time',()=>{
  for(const input of ['2026-11-30T20:00:00Z','2026-11-30T21:59:00Z'])assert.equal(N.timestamp(input,now),'Nov. 30, 2026');
  assert.equal(N.timestamp('2026-11-29T21:59:00Z',now),'Nov. 29, 2026');
  assert.doesNotMatch(N.timestamp('2026-11-30T21:59:30Z',now),/ago|hours?|mins?|Just now/i);
});
test('legacy draft time flags never add draft wording to visitor dates',()=>{
  assert.equal(N.timestamp('2026-11-30T20:00:00Z',now,'draft'),'Nov. 30, 2026');
  assert.equal(N.timestamp('2026-12-01T20:00:00Z',now,'draft'),'Date unavailable');
});
test('invalid and offset-free dates fail honestly, while Eastern calendar dates survive UTC midnight',()=>{
  assert.equal(N.timestamp('not-a-date',now),'Date unavailable');
  assert.equal(N.instant('2026-11-30T20:00:00'),null);
  assert.equal(N.date('2026-12-01T02:00:00Z'),'Nov. 30, 2026');
});
test('calendar excludes passed, cancelled, unverified and stale meetings without inferring cancellation',()=>{
  const m={starts_at:'2026-12-02T18:00:00-05:00',verified_at:'2026-11-30T20:00:00Z',status:'scheduled'};
  assert.equal(N.upcoming([m],now).length,1);
  for(const change of [{status:'cancelled'},{starts_at:'2026-11-30T16:00:00-05:00'},{verified_at:null},{verified_at:'2026-11-27T20:00:00Z'},{verified_at:'2026-12-01T20:00:00Z'}])assert.equal(N.upcoming([{...m,...change}],now).length,0);
});
test('meeting ordering compares actual instants rather than date strings',()=>{
  const common={verified_at:'2026-11-30T20:00:00Z',status:'scheduled'};
  const a={...common,starts_at:'2026-12-02T13:30:00-05:00'},b={...common,starts_at:'2026-12-02T18:00:00Z'};
  assert.deepEqual(N.upcoming([a,b],now),[b,a]);
});
test('official date-only meetings remain Time TBA without inventing a start',()=>{
  const m={starts_at:'',date:'2026-12-02',time_precision:'date',verified_at:'2026-11-30T20:00:00Z',status:'scheduled'};
  assert.equal(N.upcoming([m],now).length,1);
  assert.equal(N.upcoming([{...m,date:'2026-02-31'}],now).length,0);
  assert.equal(N.upcoming([{...m,date:'not-a-date'}],now).length,0);
  assert.equal(N.upcoming([{...m,date:'2026-11-29'}],now).length,0);
});
test('dates follow AP style: March through July are spelled out',()=>{
  const at=m=>N.date('2026-'+m+'-15T16:00:00Z');
  assert.equal(at('01'),'Jan. 15, 2026');assert.equal(at('03'),'March 15, 2026');
  assert.equal(at('07'),'July 15, 2026');assert.equal(at('09'),'Sept. 15, 2026');assert.equal(at('12'),'Dec. 15, 2026');
});
test('a hand-checked listing stays up for its own window, then drops off',()=>{
  const checked='2026-12-27T00:30:00+00:00',m={starts_at:'2027-01-20T18:00:00-05:00',verified_at:checked,status:'scheduled'};
  const at=d=>N.upcoming([m],Date.parse(d),45*86400000).length;
  assert.equal(at('2026-12-30T12:00:00Z'),1);
  assert.equal(at('2027-01-20T22:59:00Z'),1);
  assert.equal(at('2027-01-20T23:00:00Z'),0,'a meeting that has started is not upcoming');
  assert.equal(N.upcoming([{...m,starts_at:'2027-03-20T18:00:00-04:00'}],Date.parse('2027-02-11T00:00:00Z'),45*86400000).length,0,'an old check publishes nothing');
});

test('a streamed meeting counts as running from its set start for four hours', () => {
  const now = require('../assets/site-20261129/current-now.js'), start = Date.parse('2027-01-05T18:00:00-05:00'), m = { status: 'scheduled', starts_at: '2027-01-05T18:00:00-05:00' };
  assert.equal(now.running(m, start - 1), false);
  assert.equal(now.running(m, start), true);
  assert.equal(now.running(m, start + 4 * 3600000 - 1), true);
  assert.equal(now.running(m, start + 4 * 3600000), false);
  assert.equal(now.running({ ...m, starts_at: '' }, start), false);
});
