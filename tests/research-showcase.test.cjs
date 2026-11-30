const {test}=require('node:test');const assert=require('node:assert/strict');
const R=require('../assets/site-20261129/research-showcase.js');
test('totals combine only the named record sets and keep parcel links as a subset',()=>{
 const s=R.snapshot([{updated_at:'2026-11-30T03:00:00Z',payload:{stats:{permits_total:158205,broward_docs:387309,p_parcel:123815,foia_events:2410033}}}]);
 assert.equal(s.total,545514);assert.equal(s.coverage,78);assert.equal(s.linked,123815);
});
test('missing and invalid counts never become zero or a fabricated total',()=>{
 for(const rows of [[],null,[{}]])assert.throws(()=>R.snapshot(rows));
 const s=R.snapshot([{payload:{stats:{permits_total:158205,broward_docs:null,p_parcel:999999}}}]);assert.equal(s.total,null);assert.equal(s.recordings,null);assert.equal(s.coverage,null);
});
test('the source count excludes internal clocks and derived duplicates',()=>{
 const s=R.feeds({sources:[{id:'permits',status:'current'},{id:'broward',status:'stale'},{id:'supabase-sync',status:'current'},{id:'aggregate-snapshot',status:'current'},{id:'editorial-transfer-permit-v1',status:'current'}]});
 assert.equal(s.length,2);assert.equal(s[1].status,'stale');assert.throws(()=>R.feeds({}));
});
test('the application window follows Fort Lauderdale calendar dates at UTC midnight',()=>{
 assert.deepEqual(R.dateWindow(new Date('2026-11-30T03:00:00Z')),{start:'2026-11-16',end:'2026-11-29'});
});
test('zero days are preserved only in a successfully read application series',()=>{
 const s=R.applicationSeries([{applied_date:'2026-11-16'},{applied_date:'2026-11-16'},{applied_date:'2026-11-29'}],{start:'2026-11-16',end:'2026-11-29'});
 assert.equal(s.days.length,14);assert.equal(s.total,3);assert.equal(s.days[0].n,2);assert.equal(s.days[1].n,0);assert.equal(s.days[13].n,1);
 assert.throws(()=>R.applicationSeries(null,{start:'2026-11-16',end:'2026-11-29'}));
 assert.throws(()=>R.applicationSeries([{}],{start:'2026-11-16',end:'2026-11-29'}));
});
test('a capped sample retains its cap rather than becoming a complete-window claim',()=>{
 const s=R.applicationSeries([{applied_date:'2026-11-29'}],{start:'2026-11-16',end:'2026-11-29'},true);assert.equal(s.capped,true);assert.equal(s.total,1);
});
