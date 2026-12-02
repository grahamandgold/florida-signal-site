const {test}=require('node:test');
const assert=require('node:assert/strict');
const N=require('../assets/site-20261129/current-now.js');
const now=Date.parse('2026-11-30T22:00:00Z');
test('story timestamps use calendar dates without elapsed time',()=>{
  for(const input of ['2026-11-30T20:00:00Z','2026-11-30T21:59:00Z'])assert.equal(N.timestamp(input,now),'Nov 30, 2026');
  assert.equal(N.timestamp('2026-11-29T21:59:00Z',now),'Nov 29, 2026');
  assert.doesNotMatch(N.timestamp('2026-11-30T21:59:30Z',now),/ago|hours?|mins?|Just now/i);
});
test('legacy draft time flags never add draft wording to visitor dates',()=>{
  assert.equal(N.timestamp('2026-11-30T20:00:00Z',now,'draft'),'Nov 30, 2026');
  assert.equal(N.timestamp('2026-12-01T20:00:00Z',now,'draft'),'Date unavailable');
});
test('invalid and offset-free dates fail honestly, while Eastern calendar dates survive UTC midnight',()=>{
  assert.equal(N.timestamp('not-a-date',now),'Date unavailable');
  assert.equal(N.instant('2026-11-30T20:00:00'),null);
  assert.equal(N.date('2026-12-01T02:00:00Z'),'Nov 30, 2026');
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
test('rotation pauses for focus, hover, explicit pause, reduced motion, background and offscreen',()=>{
  const state={paused:false,hovered:false,focused:false,visible:true,hidden:false,reduced:false};
  assert.equal(N.canAdvance(state),true);
  for(const key of ['paused','hovered','focused','hidden','reduced'])assert.equal(N.canAdvance({...state,[key]:true}),false,key);
  assert.equal(N.canAdvance({...state,visible:false}),false);
});
