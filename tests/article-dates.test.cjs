const {test}=require('node:test');
const assert=require('node:assert/strict');
const dates=require('../assets/site-20261129/article-dates.js');
const now=Date.parse('2026-12-01T15:00:00Z');
test('story dates stay calendar-only for new and older stories',()=>{
  for(const at of ['2026-12-01T14:59:30Z','2026-12-01T13:00:00Z'])assert.equal(dates.timestamp(at,now),'Dec 1, 2026');
  assert.equal(dates.timestamp('2026-11-30T20:00:00Z',now),'Nov 30, 2026');
  assert.doesNotMatch(dates.timestamp('2026-12-01T14:59:30Z',now),/ago|hour|minute|Just now/i);
});
test('Eastern date boundaries and invalid timestamps do not invent publication dates',()=>{
  assert.equal(dates.timestamp('2026-12-01T02:00:00Z',now),'Nov 30, 2026');
  assert.equal(dates.timestamp('2026-12-02T02:00:00Z',now),'Date unavailable');
  assert.equal(dates.timestamp('2026-11-30T20:00:00',now),'Date unavailable');
  assert.equal(dates.timestamp('invalid',now),'Date unavailable');
});
