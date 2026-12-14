(function(root, factory) {
  const client = factory();
  if (typeof module === 'object' && module.exports) module.exports = client;
  else root.FloridaSignalClient = client;
})(typeof window !== 'undefined' ? window : globalThis, function() {
  'use strict';
  const FREE_WEEKLY_ID='florida-lede';
  const FREE_WEEKLY_DISPLAY_NAME='The Broward Lede';
  // Same public read boundary as the existing field map. This is a publishable key, never a service key.
  const RECORDS = 'https://jrjewmzkyluxdywyusrw.supabase.co/rest/v1/permits';
  const PUBLIC_KEY = 'sb_publishable_dEyBjKE_vcTj3YYx4p6XvA_xnkVW3Wb';
  const TOPICS = new Set(['development','neighborhoods','meetings','property','liens','storm']);
  const SELECT = 'permit_number,address,permit_type,description,valuation,applied_date,issued_date,contractor_name,status';
  function apiBase(hostname) { return /(^|\.)thefloridasignal\.com$/i.test(hostname) ? 'https://api.thefloridasignal.com' : ''; }
  function cleanQuery(value) { return String(value || '').replace(/[,()*%]/g,' ').replace(/\s+/g,' ').trim().slice(0,80); }
  function mapSearchUrl(value) { const q=String(value||'').trim().slice(0,80);return '/fort-lauderdale/neighborhoods/'+(q?'?q='+encodeURIComponent(q):''); }
  function recordUrl(value, field='address') {
    const q = cleanQuery(value);
    if (q.length < 2) throw new Error('Enter at least two characters to search.');
    const url = new URL(RECORDS);
    url.searchParams.set('select', SELECT);
    if(!['address','permit_number','contractor_name','description'].includes(field))throw new Error('Choose a supported search field.');
    url.searchParams.set(field, field==='permit_number'?'eq.'+q.toUpperCase():'ilike.*'+q+'*');
    url.searchParams.set('limit','24');
    return url.toString();
  }
  function attribution(search) {
    const p=new URLSearchParams(search), result={};
    for(const key of ['utm_source','utm_medium','utm_campaign']) {
      const value=p.get(key)||'';
      result[key]=/^[a-zA-Z0-9_-]{1,80}$/.test(value)?value:'';
    }
    return result;
  }
  function signupPayload(input, utm={}) {
    const email=String(input.email||'').trim(), zip=String(input.zip||'').trim();
    const interests=[...new Set((input.interests||[]).filter(x=>TOPICS.has(x)))];
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Enter a valid email address.');
    if(!/^\d{5}$/.test(zip))throw new Error('Enter a five-digit ZIP code.');
    if(!interests.length)throw new Error('Choose at least one topic before joining.');
    return {email,zip,cities:['fort-lauderdale'],interests,source:'florida-lede-public-20261129',...attribution(new URLSearchParams(utm).toString()),company_website:String(input.company_website||'').slice(0,200)};
  }
  function signupResult(data) {
    if(!data||data.ok!==true)throw new Error('We could not confirm your signup. Please try again or email desk@thefloridasignal.com.');
    const synced=data.delivery==='synced'&&data.mailchimp_synced===true;
    return {status:synced?'synced':data.delivery==='local_only'?'local_only':'pending',message:synced?'Your signup is saved. Watch for '+FREE_WEEKLY_DISPLAY_NAME+'. If you previously unsubscribed, email desk@thefloridasignal.com to rejoin.':'Your signup is saved. Email delivery is still being confirmed. Contact desk@thefloridasignal.com if you need help.'};
  }
  async function jsonRequest(fetcher,url,options={}) {
    const response=await fetcher(url,options);
    if(!response.ok)throw new Error(response.status===429?'Too many requests. Please wait a few minutes and try again.':'The service is temporarily unavailable. Please try again or contact desk@thefloridasignal.com.');
    try { return await response.json(); }
    catch (_) { throw new Error('We could not read the service response. Please try again or contact desk@thefloridasignal.com.'); }
  }
  async function search(fetcher,value,signal,field='address') {
    const rows=await jsonRequest(fetcher,recordUrl(value,field),{headers:{apikey:PUBLIC_KEY,Accept:'application/json'},credentials:'omit',signal});
    if(!Array.isArray(rows)||rows.length>24||rows.some(r=>!r||typeof r!=='object'||typeof r.permit_number!=='string'||(r.address!==null&&typeof r.address!=='string')))throw new Error('The record service returned an unreadable response. Please try again later.');
    return rows;
  }
  async function subscribe(fetcher,base,payload,signal) {
    return signupResult(await jsonRequest(fetcher,base+'/api/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',body:JSON.stringify(payload),signal}));
  }
  const EVENTS = new Set(['page_view','newsletter_cta','signup_email_step','newsletter_submit','newsletter_signup_saved','newsletter_error','signup_validation_error','record_search','map_search','contact_email_click','sample_request','tool_open','share_click']);
  const ENUMS={placement:new Set(['header','mobile_menu','main','footer']),status:new Set(['synced','pending','local_only','api_error','required_topic','native_validation','available','unavailable']),section:new Set(['email','zip','topics','map','search','research']),method:new Set(['native','copy','email']),record_type:new Set(['permit'])};
  function eventPayload(name,properties={},path='/',mobile=false) {
    if(!EVENTS.has(name))return null;
    const safe={device:mobile?'mobile':'desktop',source:'public-site-20261129'};
    for(const [key,value] of Object.entries(properties)) {
      if(key==='result_count'&&Number.isInteger(value)&&value>=0&&value<=24)safe[key]=value;
      else if(ENUMS[key]?.has(value))safe[key]=value;
    }
    return {event:name,page:String(path).split(/[?#]/)[0].slice(0,200),properties:safe};
  }
  function publicStories(payload) {
    if(!payload||payload.configured!==true||payload.connected!==true||!Array.isArray(payload.stories))return [];
    return payload.stories.filter(s=>s&&s.review_status==='approved'&&typeof s.title==='string'&&s.title.trim()&&typeof s.id==='string'&&Array.isArray(s.source_links)&&s.source_links.some(x=>/^https?:\/\//i.test(x))).slice(0,12);
  }
  // Every device requests the same Fort Lauderdale window, including when GPS is denied.
  async function fieldRecords(fetcher, now=new Date(), signal) {
    const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(now);
    const start=new Date(Date.parse(day)-6*86400000).toISOString().slice(0,10);
    const rows=[], seen=new Set();
    let total;
    do {
      const url=new URL(RECORDS);
      url.search=new URLSearchParams({
        select:'permit_number,applied_date,address,lat,lon,permit_type',
        and:'(applied_date.gte.'+start+',applied_date.lte.'+day+')',
        region:'eq.FTL',lat:'not.is.null',lon:'not.is.null',
        order:'applied_date.desc,permit_number.asc',limit:1000,offset:rows.length
      });
      const response=await fetcher(url.toString(),{headers:{apikey:PUBLIC_KEY,Prefer:'count=exact'},
        credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal});
      const range=/^(\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range')||'');
      const page=response.ok && await response.json();
      if(!range||!Array.isArray(page)||!page.length||page.length>1000||+range[1]!==rows.length||
        +range[2]!==rows.length+page.length-1||+range[3]>7000||+range[3]<=+range[2]||
        (total!==undefined&&+range[3]!==total)) throw Error('Incomplete week');
      total=+range[3];
      for(const r of page){
        if(!r||typeof r.permit_number!=='string'||!r.permit_number||seen.has(r.permit_number)||
          !Number.isFinite(r.lat)||!Number.isFinite(r.lon)||r.lat<25.9||r.lat>26.36||r.lon< -80.36||r.lon> -80.04||
          typeof r.permit_type!=='string'||(r.address!==null&&typeof r.address!=='string')||
          !/^\d{4}-\d\d-\d\d$/.test(r.applied_date)||r.applied_date<start||r.applied_date>day)
          throw Error('Record check failed');
        seen.add(r.permit_number);
        rows.push(r);
      }
    } while(rows.length<total);
    return {start,day,rows};
  }
  return Object.freeze({fieldRecords,FREE_WEEKLY_ID,FREE_WEEKLY_DISPLAY_NAME,apiBase,cleanQuery,mapSearchUrl,recordUrl,attribution,signupPayload,signupResult,search,subscribe,eventPayload,publicStories});
});
