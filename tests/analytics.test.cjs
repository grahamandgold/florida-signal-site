const {test}=require('node:test');
const assert=require('node:assert/strict');
const A=require('../assets/site-20261129/analytics.js');
const C=require('../assets/site-20261129/client.js');

test('Google Analytics is limited to the exact public hosts',()=>{
  assert.equal(A.allowedHost('thefloridasignal.com'),true);
  assert.equal(A.allowedHost('www.thefloridasignal.com'),true);
  for(const host of ['localhost','127.0.0.1','api.thefloridasignal.com','thefloridasignal.com.example.com','fake-thefloridasignal.com'])assert.equal(A.allowedHost(host),false);
});
test('Google page metadata strips search text, contact details, fragments and arbitrary titles',()=>{
  const page=A.pageInfo('https://thefloridasignal.com/search/?q=123+Private+Street&email=owner%40example.com&zip=33301&permit=BLD123#owner@example.com','https://thefloridasignal.com/map/?q=private');
  assert.deepEqual(page,{page_location:'https://thefloridasignal.com/search/',page_referrer:'https://thefloridasignal.com/map/',page_title:'Florida Signal · Record search'});
  assert.equal(A.pageInfo('https://thefloridasignal.com/owner%40example.com').page_location,'https://thefloridasignal.com/other/');
});
test('safe campaign tags survive, while external referrer details and unsafe campaign values do not',()=>{
  const page=A.pageInfo('https://thefloridasignal.com/?utm_source=linkedin&utm_medium=profile&utm_campaign=founding&utm_content=email%40example.com','https://linkedin.com/in/private-profile/?token=private');
  assert.equal(page.page_location,'https://thefloridasignal.com/?utm_source=linkedin&utm_medium=profile&utm_campaign=founding');
  assert.equal(page.page_referrer,'https://linkedin.com/');
  assert.equal(A.pageInfo('https://thefloridasignal.com/?utm_campaign=33301&utm_source=owner%40example.com').page_location,'https://thefloridasignal.com/');
});
test('debug mode is absent in normal traffic and requires an explicit test flag',()=>{
  assert.equal(Object.hasOwn(A.pageInfo('https://thefloridasignal.com/'),'debug_mode'),false);
  const page=A.pageInfo('https://thefloridasignal.com/?fs_analytics_debug=1');
  assert.equal(page.debug_mode,true);assert.equal(page.page_location,'https://thefloridasignal.com/');
});
test('unknown, malformed, future-dated and expired choices never authorize analytics',()=>{
  const now=Date.now();
  for(const raw of [null,'bad','{}',JSON.stringify({choice:'yes',at:now}),JSON.stringify({choice:'granted',at:now-A.LIFETIME-1}),JSON.stringify({choice:'granted',at:now+120000})])assert.equal(A.consentValue(raw,now),null);
  assert.equal(A.consentValue(JSON.stringify({choice:'granted',at:now}),now),'granted');
  for(const age of [0,A.LIFETIME*4])assert.equal(A.consentValue(JSON.stringify({choice:'denied',at:now-age}),now),'denied','a no has no end date');
});
test('readers are counted by default, asked first in Europe and the Pacific time zone, and never counted after a no',()=>{
  for(const zone of ['America/New_York','America/Detroit','America/Chicago','America/Denver','America/Toronto','UTC'])assert.equal(A.startingChoice({zone}),'granted',zone);
  for(const zone of ['','Europe/Paris','Europe/London','Atlantic/Reykjavik','Asia/Nicosia','America/Los_Angeles'])assert.equal(A.startingChoice({zone}),null,zone);
  const zone='America/New_York';
  assert.equal(A.startingChoice({zone,stored:'denied'}),'denied');
  assert.equal(A.startingChoice({zone,closedAt:Date.now()-A.LIFETIME*4}),'denied');
  assert.equal(A.startingChoice({zone,gpc:true}),'denied');
  assert.equal(A.startingChoice({zone:'Europe/Paris',gpc:true,stored:'granted'}),'granted');
});
test('only allowlisted interaction metadata reaches Google, without duplicate page views',()=>{
  const e=A.safeEvent({event:'newsletter_signup_saved',properties:{status:'synced',email:'owner@example.com',zip:'33301',q:'123 Private Street',record_id:'BLD123'}},C);
  assert.deepEqual(e,{name:'newsletter_signup_saved',properties:{status:'synced'}});
  assert.equal(A.safeEvent({event:'page_view'},C),null);
  assert.equal(A.safeEvent({event:'made_up',properties:{email:'owner@example.com'}},C),null);
});

const publishedArticleIds = ["fsa_01M8Q3HK18ADBA4739BWWFK08E", "fsa_01M8Q3HK18W9CH4PAW60PPPR82", "fsa_01M8Q3HK18H406JYF4WAAD3T28", "fsa_01M8Q3HK18GMQAD7HWKZPTG1AK", "fsa_01M8Q3HK18YE73423CDV6G6YF7", "fsa_01M8Q3HK18J09H0RJ6XJD7QEGQ", "fsa_01M8Q3HK18Y6HKSVFWWPVEMTA3", "fsa_01M8Q3HK18Q23Q97F0M8QMGS3W", "fsa_01M8Q3HK18QANC23FXDGT9NNG3", "fsa_01M8Q3HK19WYTZ4AD4VX80XHFE", "fsa_01M8Q3HK19XBCHBGEN0TDQ9HBK", "fsa_01M8Q3HK19Y7TYN330BRJWVCHX", "fsa_01M8Q51CJ2B3YD8AHBH3DCPRV1", "fsa_01M8Q51CJ2D1DDRVZ16M1WSW1T"];

test('every current permanent article preserves its public ID and campaign attribution without contact or search data',()=>{
  for(const id of publishedArticleIds){
    const path='/news/'+id+'/';
    const info=A.pageInfo('https://thefloridasignal.com'+path+'?utm_source=florida_lede&utm_medium=email&utm_campaign=florida-lede-2026-12-01&utm_content=email%40example.com&q=Private+Address&email=owner%40example.com#private','https://thefloridasignal.com'+path+'?email=private');
    assert.equal(info.page_location,'https://thefloridasignal.com'+path+'?utm_source=florida_lede&utm_medium=email&utm_campaign=florida-lede-2026-12-01');
    assert.equal(info.page_referrer,'https://thefloridasignal.com'+path);
    assert.equal(info.page_title,'Florida Signal · News article');
  }
});
test('free-text slugs, malformed article IDs and private paths remain collapsed',()=>{
  for(const path of ['/news/owner@example.com/','/news/fsa_01M8Q3HK18ADBA4739BWWFK08E/private/','/news/fsa_01M8Q3HK18ADBA4739BWWFK08I/','/news/fsa_01M8Q3HK18ADBA4739BWWFK08E','/my-signal/profile/','/news/drafts/']){
    assert.equal(A.safePath(path),'/other/');
  }
});

test('meetings and research retain useful page names without query strings',()=>{
  for(const [path,name] of [['/meetings/','Meetings'],['/site-brief/','Site Brief'],['/development/','Development'],['/fort-lauderdale/graphics/','Research']]){
    const info=A.pageInfo('https://thefloridasignal.com'+path+'?address=secret#private');
    assert.equal(info.page_title,'Florida Signal · '+name);
    assert.equal(info.page_location,'https://thefloridasignal.com'+path);
  }
});

test('Nearby opts out before storage, consent or network access',()=>{
  assert.equal(A.install({location:{pathname:'/nearby/'}}),null);
  assert.equal(A.install({document:{currentScript:{hasAttribute:k=>k==='data-local-only'}}}),null);
});
