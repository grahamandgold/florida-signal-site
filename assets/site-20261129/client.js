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
  function apiBase(hostname) { return /(^|\.)thefloridasignal\.com$/i.test(hostname) ? 'https://api.thefloridasignal.com' : ''; }
  function cleanQuery(value) { return String(value || '').replace(/[,()*%]/g,' ').replace(/\s+/g,' ').trim().slice(0,80); }
  function mapSearchUrl(value) { const q=String(value||'').trim().slice(0,80);return '/fort-lauderdale/neighborhoods/'+(q?'?q='+encodeURIComponent(q):''); }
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
    return {email,zip,cities:['fort-lauderdale'],interests,source:'florida-lede-public-20261129'+(MARKETS.includes(input.next)?'-next-'+input.next:''),...attribution(new URLSearchParams(utm).toString()),company_website:String(input.company_website||'').slice(0,200)};
  }
  function signupResult(data) {
    if(!data||data.ok!==true)throw new Error('We could not confirm your signup. Please try again or email desk@thefloridasignal.com.');
    const synced=data.delivery==='synced'&&data.mailchimp_synced===true;
    return {status:synced?'synced':data.delivery==='local_only'?'local_only':'pending',message:synced?'Your signup is saved. Watch for '+FREE_WEEKLY_DISPLAY_NAME+'. If you previously unsubscribed, email desk@thefloridasignal.com to rejoin.':'Your signup is saved. Email delivery is still being confirmed. Contact desk@thefloridasignal.com if you need help.'};
  }
  async function jsonRequest(fetcher,url,options={}) {
    let response;
    try { response=await fetcher(url,options); }
    catch (error) { throw error.name==='AbortError'?error:new Error('We couldn’t reach our service. Check your connection and try again, or email desk@thefloridasignal.com.'); }
    if(!response.ok)throw new Error(response.status===429?'Too many requests. Please wait a few minutes and try again.':'The service is temporarily unavailable. Please try again or contact desk@thefloridasignal.com.');
    try { return await response.json(); }
    catch (_) { throw new Error('We could not read the service response. Please try again or contact desk@thefloridasignal.com.'); }
  }
  async function subscribe(fetcher,base,payload,signal) {
    return signupResult(await jsonRequest(fetcher,base+'/api/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',body:JSON.stringify(payload),signal}));
  }
  const EVENTS = new Set(['page_view','newsletter_cta','signup_email_step','newsletter_submit','newsletter_signup_saved','newsletter_error','signup_validation_error','record_search','map_search','contact_email_click','sample_request','tool_open','share_click','brief_inquiry','coverage_request','intelligence_promo','research_tool','report_start']);
  // Where readers can ask us to go next. A vote travels in `section`, one of the fields /api/events keeps.
  const MARKETS=['palm-beach','miami-dade','southwest-florida','tampa-bay','orlando','jacksonville'];
  const ENUMS={placement:new Set(['header','mobile_menu','main','footer']),status:new Set(['synced','pending','local_only','api_error','required_topic','native_validation','available','unavailable']),section:new Set(['email','zip','topics','map','search','research',...MARKETS]),method:new Set(['native','copy','email']),record_type:new Set(['permit']),promo:new Set(['overview','map','neighborhoods','property','nearby','spotlight','market','brief','story'])};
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
  // Fixed, public windows for everyone. No reader input, position or radius
  // reaches the server. Never treat a missing page as an empty neighborhood.
  async function windowRows(fetcher,signal,table,params,id) {
    const rows=[],seen=new Set();
    let total;
    do {
      const url=new URL(table,RECORDS);
      url.search=new URLSearchParams({...params,limit:1000,offset:rows.length});
      const response=await fetcher(url.toString(),{headers:{apikey:PUBLIC_KEY,Prefer:'count=exact'},
        credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal});
      const range=/^(\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range')||'');
      const page=response.ok && await response.json();
      if(!range||!Array.isArray(page)||!page.length||page.length>1000||+range[1]!==rows.length||
        +range[2]!==rows.length+page.length-1||+range[3]>7000||+range[3]<=+range[2]||
        (total!==undefined&&+range[3]!==total)) throw Error('Incomplete week');
      total=+range[3];
      for(const row of page){
        if(!row||typeof row[id]!=='string'||!row[id].trim()||seen.has(row[id]))throw Error('Missing or duplicate ID');
        seen.add(row[id]);rows.push(row);
      }
    } while(rows.length<total);
    return rows;
  }
  function windowStart(day,days){
    return new Date(Date.parse(day)-(days-1)*86400000).toISOString().slice(0,10);
  }
  async function fieldRecords(fetcher,now=new Date(),signal) {
    const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(now);
    const start=windowStart(day,7);
    const rows=await windowRows(fetcher,signal,'permits',{
      select:'permit_number,applied_date,address,lat,lon,permit_type',
      and:'(applied_date.gte.'+start+',applied_date.lte.'+day+')',
      region:'eq.FTL',lat:'not.is.null',lon:'not.is.null',order:'applied_date.desc,permit_number.asc'
    },'permit_number');
    for(const r of rows){
      if(!Number.isFinite(r.lat)||!Number.isFinite(r.lon)||r.lat<25.9||r.lat>26.36||r.lon< -80.36||r.lon> -80.04||
        typeof r.permit_type!=='string'||(r.address!==null&&typeof r.address!=='string')||
        !validDay(r.applied_date)||r.applied_date<start||r.applied_date>day)
        throw Error('Record check failed');
    }
    return {start,day,rows};
  }
  // The same week's filings that have no location. Context for the map's count, so a failure never blocks the map.
  async function unlocatedFilings(fetcher,start,day,signal) {
    const url=new URL(RECORDS);
    url.search=new URLSearchParams({select:'permit_type',and:'(applied_date.gte.'+start+',applied_date.lte.'+day+')',region:'eq.FTL',or:'(lat.is.null,lon.is.null)',order:'permit_number.asc',limit:'1000'});
    const response=await fetcher(url.toString(),{headers:{apikey:PUBLIC_KEY},credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal});
    const rows=response.ok&&await response.json();
    if(!Array.isArray(rows)||rows.length>=1000)throw Error('Filing count unavailable');
    return {total:rows.length,paperwork:rows.filter(r=>r.permit_type==='Contractor Document Updates').length};
  }
  // Where a permit address sits. The county's lot map leaves out the street address of many condo towers.
  async function addressSpots(fetcher,start) {
    const url=new URL(RECORDS);
    url.search=new URLSearchParams({select:'address,lat,lon',address:'ilike.'+start.replace(/[^A-Z0-9 ]/g,'')+'*',region:'eq.FTL',lat:'not.is.null',lon:'not.is.null',limit:'60'});
    const response=await fetcher(url.toString(),{headers:{apikey:PUBLIC_KEY},credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
    const rows=response.ok&&await response.json();
    if(!Array.isArray(rows))throw Error('Address records unavailable');
    const found=new Map();
    for(const r of rows){
      const address=typeof r.address==='string'?r.address.split(/[#,]|\b(?:UNIT|APT|STE)\b/)[0].replace(/\s+/g,' ').trim():'';
      if(address&&Number.isFinite(r.lat)&&Number.isFinite(r.lon)&&!found.has(address))found.set(address,{address,lat:r.lat,lon:r.lon});
    }
    return [...found.values()];
  }
  function validDay(s){
    return /^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  }
  async function countyRecords(fetcher,kind,day,signal) {
    // FAA cases only. County deeds and easements are on hold. See HELD_SOURCES in signals.js.
    if(!validDay(day)||kind!=='faa')throw Error('Invalid public window');
    const start=windowStart(day,90);
    const rows=await windowRows(fetcher,signal,'faa_oeaaa',{
      select:'asn,date_entered,structure_type,agl_height,nearest_city,lat,lon,in_broward',in_broward:'eq.true',
      and:'(date_entered.gte.'+start+',date_entered.lte.'+day+')',order:'date_entered.desc,asn.asc'
    },'asn');
    for(const r of rows){
      if(!validDay(r.date_entered)||r.date_entered<start||r.date_entered>day)throw Error('Invalid county date');
      if(r.in_broward!==true||!Number.isFinite(r.lat)||!Number.isFinite(r.lon))throw Error('FAA location');
    }
    return {start,day,rows};
  }
  return Object.freeze({fieldRecords,unlocatedFilings,addressSpots,countyRecords,FREE_WEEKLY_ID,FREE_WEEKLY_DISPLAY_NAME,apiBase,cleanQuery,mapSearchUrl,attribution,signupPayload,signupResult,subscribe,eventPayload,publicStories});
});
