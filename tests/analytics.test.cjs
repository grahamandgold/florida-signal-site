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
  assert.equal(A.consentValue(JSON.stringify({choice:'denied',at:now}),now),'denied');
});
test('only allowlisted interaction metadata reaches Google, without duplicate page views',()=>{
  const e=A.safeEvent({event:'newsletter_signup_saved',properties:{status:'synced',email:'owner@example.com',zip:'33301',q:'123 Private Street',record_id:'BLD123'}},C);
  assert.deepEqual(e,{name:'newsletter_signup_saved',properties:{status:'synced'}});
  assert.equal(A.safeEvent({event:'page_view'},C),null);
  assert.equal(A.safeEvent({event:'made_up',properties:{email:'owner@example.com'}},C),null);
});
