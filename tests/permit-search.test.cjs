const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../assets/site-20261129/permit-search.js');

const params=plan=>new URL(S.request(plan.filters)).searchParams;
const label=v=>{const p=S.parseAddress(v);return p.state==='ready'?p.label:p.state+':'+p.reason;};
const row=(n,o={})=>({permit_number:'BLD-'+String(n).padStart(4,'0'),address:'2001 N OCEAN BLVD',applied_date:'2026-11-24T00:00:00',...o});
const serve=rows=>async()=>({ok:true,json:async()=>rows});

test('one address typed many ways becomes the same search',()=>{
  const same=['2001 N Ocean Blvd','2001 N. Ocean Blvd.','2001 North Ocean Boulevard','2001 north ocean blvd','  2001   N Ocean   Blvd ',
    '2001 N Ocean Blvd, Fort Lauderdale, FL 33305','2001 N Ocean Blvd Fort Lauderdale FL 33305','2001 N Ocean Blvd, Ft. Lauderdale, Florida',
    '2001 N Ocean Blvd, Fort Lauderdale, FL 33305, USA','2001 N Ocean Blvd\nFort Lauderdale, FL 33305',
    'https://www.google.com/maps/place/2001+N+Ocean+Blvd,+Fort+Lauderdale,+FL+33305/@26.15,-80.1,17z'];
  for(const v of same)assert.equal(label(v),'2001 N OCEAN BLVD',v);
  assert.equal(label('1607 Southeast 13th Street'),'1607 SE 13 ST');
  assert.equal(label('1607 S.E. 13th St'),'1607 SE 13 ST');
  assert.equal(label('6000 North Federal Highway'),'6000 N FEDERAL HWY');
  assert.equal(label('2070 SW 31 Avenue'),'2070 SW 31 AVE');
});
test('a unit number is kept but does not hide the rest of the building',()=>{
  for(const v of ['2001 N Ocean Blvd #1304','2001 N Ocean Blvd Unit 1304','2001 N Ocean Blvd Apt 1304, Fort Lauderdale']){
    const p=S.parseAddress(v);assert.equal(p.label,'2001 N OCEAN BLVD',v);assert.equal(p.unit,'1304',v);
  }
});
test('the pattern matches the way the city stores addresses and not the neighbors',()=>{
  const match=(typed,stored)=>new RegExp(S.addressPattern(S.parseAddress(typed)),'i').test(stored);
  for(const stored of ['2001 N OCEAN BLVD','2001  N OCEAN BLVD','2001 N OCEAN BLVD #1304,  333'])assert.ok(match('2001 N Ocean Blvd',stored),stored);
  for(const stored of ['12001 N OCEAN BLVD','2001 S OCEAN BLVD','2001 N OCEAN DR'])assert.ok(!match('2001 N Ocean Blvd',stored),stored);
  assert.ok(!match('1607 SE 13 St','1607 SE 13 AVE'));assert.ok(!match('1607 SE 1 St','1607 SE 13 ST'));
});
test('search order is fixed: newest first, then permit number',()=>{
  for(const [field,value] of [['address','2001 N Ocean Blvd'],['permit_number','BLD-GEN-26110537'],['contractor_name','PG Restoration'],['description','soffit']]){
    const q=params(S.plan(value,field));
    assert.equal(q.get('order'),'applied_date.desc.nullslast,permit_number.desc',field);
    assert.equal(q.get('limit'),String(S.PAGE+1),field);
  }
});
test('loading older filings continues after the last row and repeats nothing',async()=>{
  // A small copy of the record service: it applies the same order, cursor and limit.
  const all=[...Array(60)].map((_,i)=>row(i,{applied_date:'2026-11-'+String(1+Math.floor(i/7)).padStart(2,'0')}));
  all.push(row(900,{applied_date:null}),row(901,{applied_date:null}));
  const sorted=[...all].sort((a,b)=>a.applied_date===b.applied_date?b.permit_number.localeCompare(a.permit_number):a.applied_date===null?1:b.applied_date===null?-1:b.applied_date.localeCompare(a.applied_date));
  const plan=S.plan('2001 N Ocean Blvd'),seen=[];let after=null;
  const fetcher=async url=>{
    const q=new URL(url).searchParams,or=q.get('or');let rows=sorted;
    if(or){
      const [,day,number]=/^\(applied_date\.lt\.([\d-]+),and\(applied_date\.eq\.[\d-]+,permit_number\.lt\."([^"]+)"\),applied_date\.is\.null\)$/.exec(or);
      rows=sorted.filter(r=>r.applied_date===null||r.applied_date<day||(r.applied_date===day&&r.permit_number<number));
    }else if(q.get('applied_date')==='is.null')rows=sorted.filter(r=>r.applied_date===null&&r.permit_number<q.get('permit_number').slice(4,-1));
    return{ok:true,json:async()=>rows.slice(0,Number(q.get('limit')))};
  };
  for(let i=0;i<9;i++){
    const page=await S.page(fetcher,plan,{after});seen.push(...page.rows.map(r=>r.permit_number));
    // Filings that arrive while someone is reading can't shift the next page.
    sorted.unshift(row(1000+i,{applied_date:'2026-12-2'+i}));
    if(!page.more)break;after=page.rows.at(-1);
  }
  assert.equal(new Set(seen).size,seen.length,'no repeats');
  assert.deepEqual(new Set(seen),new Set(all.map(r=>r.permit_number)),'no gaps');
});
test('an empty or half-typed search asks for more instead of reporting no permits',()=>{
  for(const v of ['','   ','2001','Blvd','N'])assert.equal(S.plan(v).state,'incomplete',JSON.stringify(v));
  for(const field of ['permit_number','contractor_name','description'])assert.equal(S.plan('a',field).state,'incomplete');
  assert.equal(S.plan('Ocean Blvd and Sunrise Blvd').state,'clarify');
  assert.equal(S.plan('33305').state,'clarify');
  assert.throws(()=>S.plan('query','unsupported'));
});
test('addresses outside Fort Lauderdale are named as outside coverage and never searched',()=>{
  const out=v=>{const p=S.plan(v);assert.equal(p.state,'outside',v);assert.equal(p.filters,undefined,v);return p.where;};
  assert.equal(out('4500 Hollywood Blvd, Hollywood, FL'),'Hollywood');
  assert.equal(out('100 E Las Olas Blvd, Miami, FL 33131'),'Miami');
  assert.equal(out('10 N Ocean Blvd, Pompano Beach'),'Pompano Beach');
  assert.equal(out('10 Main St, Albany, NY 12207'),'Albany');
  assert.match(out('100 N Ocean Blvd 33062'),/33062/);
  assert.equal(S.plan('Hollywood').state,'clarify');
  for(const name of S.BROWARD)assert.equal(S.plan('100 N Main St, '+name+', FL').state,'outside',name);
});
test('a Fort Lauderdale mailing address outside the city limits is flagged, not refused',()=>{
  const p=S.parseAddress('100 SW 70th Ave, Fort Lauderdale, FL 33317');
  assert.equal(p.state,'ready');assert.equal(p.mailingCity,true);
  assert.equal(S.parseAddress('2001 N Ocean Blvd, Fort Lauderdale, FL 33305').mailingCity,false);
});
test('no matches is an answer; a failed or damaged response is an error',async()=>{
  const plan=S.plan('9999 SE 13th St');
  assert.deepEqual(await S.page(serve([]),plan),{rows:[],more:false});
  for(const damaged of [null,{},[{address:'A'}],[{permit_number:'P',address:5}],[...Array(S.PAGE+2)].map((_,i)=>row(i))])
    await assert.rejects(S.page(serve(damaged),plan));
  await assert.rejects(S.page(async()=>({ok:false,status:400}),plan));
});
test('a slow database gets two more tries, then the failure is reported',async()=>{
  const plan=S.plan('2001 N Ocean Blvd');let calls=0;
  const slowOnce=async()=>++calls<2?{ok:false,status:500}:{ok:true,json:async()=>[row(1)]};
  assert.equal((await S.page(slowOnce,plan,{pause:0})).rows.length,1);assert.equal(calls,2);
  calls=0;await assert.rejects(S.page(async()=>{calls++;throw new TypeError('offline');},plan,{pause:0}));assert.equal(calls,3);
  calls=0;await assert.rejects(S.page(async()=>{calls++;return{ok:false,status:401};},plan,{pause:0}));assert.equal(calls,1);
});
test('a missing direction offers choices instead of mixing two properties',()=>{
  const plan=S.plan('2001 Ocean Blvd');
  assert.deepEqual(S.choices(plan,[row(1),row(2,{address:'2001 S OCEAN BLVD'}),row(3,{address:'2001 N OCEAN BLVD #4'})]),['2001 N OCEAN BLVD','2001 S OCEAN BLVD']);
  assert.deepEqual(S.choices(S.plan('2001 N Ocean Blvd'),[row(1)]),[]);
});
test('search reads the public permit table with public columns and cannot change the query',()=>{
  const u=new URL(S.request(S.plan('San Marco,(roof)*%&select=*').filters));
  assert.equal(u.hostname,'jrjewmzkyluxdywyusrw.supabase.co');assert.equal(u.pathname,'/rest/v1/permits');
  assert.deepEqual(u.searchParams.getAll('select'),[S.SELECT]);
  assert.doesNotMatch(S.SELECT,/owner|phone|email|applicant/);
  assert.equal(params(S.plan('bld-gen-26110537','permit_number')).get('permit_number'),'eq.BLD-GEN-26110537');
});
