const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../assets/site-20261129/client.js');
const valid={email:'reader@example.com',zip:'33301',interests:['development','property']};
test('signup requires ZIP and a supported topic and never requests other city coverage',()=>{
  assert.throws(()=>C.signupPayload({...valid,zip:''}));
  assert.throws(()=>C.signupPayload({...valid,interests:['unsupported']}));
  assert.throws(()=>C.signupPayload({...valid,email:'invalid'}));
  const p=C.signupPayload({...valid,interests:['property','property','unsupported']});
  assert.deepEqual(p.cities,['fort-lauderdale']);assert.deepEqual(p.interests,['property']);
});
test('signup preserves the existing API contract without subscription or credential expansion',async()=>{
  let request;
  const fetcher=async(url,options)=>{request={url,options};return{ok:true,json:async()=>({ok:true,delivery:'synced',mailchimp_synced:true})};};
  const payload=C.signupPayload(valid,{utm_source:'linkedin',utm_campaign:'founding'});
  const result=await C.subscribe(fetcher,'https://api.thefloridasignal.com',payload);
  assert.equal(request.url,'https://api.thefloridasignal.com/api/subscribe');
  assert.equal(request.options.method,'POST');assert.equal(request.options.credentials,'omit');
  assert.deepEqual(JSON.parse(request.options.body),payload);assert.equal(result.status,'synced');
  assert.match(result.message,/signup is saved/);assert.doesNotMatch(result.message,/email (was )?sent|delivered|confirmed subscription/i);
});
test('pending and local-only capture never claim delivery or subscription activation',()=>{
  for(const delivery of ['pending','local_only',undefined]){
    const r=C.signupResult({ok:true,delivery,mailchimp_synced:false});
    assert.match(r.message,/still being confirmed/);assert.doesNotMatch(r.message,/You.re in|sent|delivered|activated/);
  }
  assert.throws(()=>C.signupResult({ok:false}));assert.throws(()=>C.signupResult(null));
});
test('API failure and rate limits remain errors, not captured or subscribed states',async()=>{
  await assert.rejects(C.subscribe(async()=>({ok:false,status:429}),'',C.signupPayload(valid)),/wait a few minutes/);
  await assert.rejects(C.subscribe(async()=>({ok:false,status:500}),'',C.signupPayload(valid)),/temporarily unavailable/);
});
test('public search is bounded, sanitizes filter syntax and uses the existing permit table',()=>{
  const u=new URL(C.recordUrl('San Marco,(roof)*%'));
  assert.equal(u.hostname,'jrjewmzkyluxdywyusrw.supabase.co');assert.equal(u.pathname,'/rest/v1/permits');
  assert.equal(u.searchParams.get('limit'),'24');assert.equal(u.searchParams.get('address'),'ilike.*San Marco roof*');
  assert.equal(new URL(C.recordUrl('bld-123','permit_number')).searchParams.get('permit_number'),'eq.BLD-123');
  assert.throws(()=>C.recordUrl('query','unsupported'));
  assert.equal(C.cleanQuery('x'.repeat(100)).length,80);assert.throws(()=>C.recordUrl('a'));
});
test('missing, malformed or unavailable records are not zero results or demo substitutes',async()=>{
  for(const payload of [null,{},[{address:'A'}],[...Array(25)].map(()=>({permit_number:'P',address:'A'}))]){
    await assert.rejects(C.search(async()=>({ok:true,json:async()=>payload}),'test'));
  }
  await assert.rejects(C.search(async()=>({ok:false,status:503}),'test'));
  assert.deepEqual(await C.search(async()=>({ok:true,json:async()=>[]}),'test'),[]);
  assert.deepEqual(await C.search(async()=>({ok:true,json:async()=>[{permit_number:'BLD-1',address:null}]}),'test'),[{permit_number:'BLD-1',address:null}]);
});
test('unapproved, unconnected or unsourced CMS items never become public news',()=>{
  const approved={id:'A',title:'Public item',review_status:'approved',source_links:['https://example.com/record']};
  assert.deepEqual(C.publicStories({configured:false,connected:true,stories:[approved]}),[]);
  assert.deepEqual(C.publicStories({configured:true,connected:false,stories:[approved]}),[]);
  const items=[approved,{...approved,id:'B',review_status:'draft'},{...approved,id:'C',source_links:[]}];
  assert.deepEqual(C.publicStories({configured:true,connected:true,stories:items}),[approved]);
});
test('analytics omit contact fields, queries, unsupported status and arbitrary free text',()=>{
  const payload=C.eventPayload('record_search',{email:valid.email,zip:valid.zip,query:'123 Main',result_count:3,status:'available',placement:'reader@example.com'},'/search/?q=123#contact',true);
  assert.equal(payload.page,'/search/');assert.equal(payload.properties.result_count,3);
  assert.doesNotMatch(JSON.stringify(payload),/reader@example|33301|123 Main|q=|contact/);
  assert.equal(C.eventPayload('arbitrary_event',{}),null);
  assert.equal(C.attribution('?utm_source=reader@example.com').utm_source,'');
});
test('production API targeting excludes lookalike hosts and local previews',()=>{
  assert.equal(C.apiBase('thefloridasignal.com'),'https://api.thefloridasignal.com');
  assert.equal(C.apiBase('www.thefloridasignal.com'),'https://api.thefloridasignal.com');
  assert.equal(C.apiBase('thefloridasignal.com.evil.test'),'');assert.equal(C.apiBase('127.0.0.1'),'');
});
test('map searches open visible full-map results and cannot inject another destination',()=>{
  assert.equal(C.mapSearchUrl('  San Marco  '),'/fort-lauderdale/neighborhoods/?q=San%20Marco');
  assert.doesNotMatch(C.mapSearchUrl('https://example.invalid/?embed=map'),/\?embed=map/);
  assert.equal(new URL(C.mapSearchUrl('x'.repeat(100)),'https://thefloridasignal.com').searchParams.get('q').length,80);
});

test('Nearby checks a fixed Eastern week without reader coordinates or credentials', async()=>{
  const req=[];
  const read=async(url,opts)=>{
    req.push({url,opts});
    const i=req.length-1;
    return {ok:true,headers:{get:()=>i+'-'+i+'/2'},json:async()=>[{permit_number:'P'+i,
      applied_date:'2026-12-11',lat:26.11,lon:-80.12,address:null,permit_type:'Application'}]};
  };
  const result=await C.fieldRecords(read,new Date('2026-12-14T01:40Z'));
  assert.equal(result.day,'2026-12-13');
  assert.equal(result.start,'2026-12-07');
  assert.equal(result.rows.length,2);
  assert.equal(req[0].opts.credentials,'omit');
  const args=new URL(req[1].url).searchParams;
  assert.equal(args.get('offset'),'1');assert.equal(args.get('region'),'eq.FTL');
  assert.equal(args.get('lat'),'not.is.null');assert.equal(args.get('lon'),'not.is.null');
  assert.doesNotMatch(args.get('select'),/owner|contractor|applicant/);
});

test('Nearby fails closed on empty pages, bad coordinates and duplicate records',async()=>{
  const good={permit_number:'X',applied_date:'2026-12-13',lat:26.1,lon:-80.1,address:'A',permit_type:'Document'};
  for(const page of [[],[good,good],[{...good,lat:0}],[{...good,applied_date:'2026-12-01'}]]){
    const read=async()=>({ok:true,headers:{get:()=>'0-'+(page.length-1)+'/'+page.length},json:async()=>page});
    await assert.rejects(C.fieldRecords(read,new Date('2026-12-14T01:40Z')));
  }
});
