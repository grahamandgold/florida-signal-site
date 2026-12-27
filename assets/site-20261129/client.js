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
  // The city stores "1607 SE 13 ST". Readers type "1607 SE 13th Street".
  const STREET_WORDS={northeast:'NE',northwest:'NW',southeast:'SE',southwest:'SW',street:'ST',avenue:'AVE',boulevard:'BLVD',highway:'HWY',terrace:'TER',court:'CT',place:'PL',drive:'DR',lane:'LN',circle:'CIR',parkway:'PKWY'};
  function addressQuery(value) {
    const words=value.replace(/\./g,' ').replace(/\b(\d+)(?:st|nd|rd|th)\b/gi,'$1').replace(/\s+/g,' ').trim().split(' ');
    // Only the number, direction and street type are abbreviated. "Lane Park" stays as typed.
    if(!/^\d+[a-z]?$/i.test(words[0])||words.length<3)return words.join(' ');
    return words.map((word,i)=>i===1&&/^(north|south|east|west)$/i.test(word)&&words.length>3?word[0].toUpperCase():i>1||/^(north|south)(east|west)$/i.test(word)?(STREET_WORDS[word.toLowerCase()]||word):word).join(' ');
  }
  function mapSearchUrl(value) { const q=String(value||'').trim().slice(0,80);return '/fort-lauderdale/neighborhoods/'+(q?'?q='+encodeURIComponent(q):''); }
  function recordUrl(value, field='address') {
    const q = cleanQuery(value);
    if (q.length < 2) throw new Error('Enter at least two characters to search.');
    const url = new URL(RECORDS);
    url.searchParams.set('select', SELECT);
    if(!['address','permit_number','contractor_name','description'].includes(field))throw new Error('Choose a supported search field.');
    url.searchParams.set(field, field==='permit_number'?'eq.'+q.toUpperCase():'ilike.*'+(field==='address'?addressQuery(q):q)+'*');
    // Newest first. Without an order the service returns any 24 matches and can leave out the latest filing.
    url.searchParams.set('order','applied_date.desc.nullslast');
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
  function validDay(s){
    return /^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  }
  async function countyRecords(fetcher,kind,day,signal) {
    if(!validDay(day)||!['transfers','faa'].includes(kind))throw Error('Invalid public window');
    const air=kind==='faa',start=windowStart(day,air?90:14);
    const date=air?'date_entered':'recording_date',id=air?'asn':'instrument_number';
    const fields=air?{
      select:'asn,date_entered,structure_type,agl_height,nearest_city,lat,lon,in_broward',
      in_broward:'eq.true'
    }:{
      select:'instrument_number,doc_type_code,recording_date,folio_canonical,latitude,longitude,address,verified_flag,verification_state,matched_parcel_count,linkage_method',
      map_eligible:'is.true',doc_type_code:'in.(D,EAS)',verification_state:'eq.VERIFIED',
      matched_parcel_count:'eq.1',linkage_method:'eq.DIRECT_EXACT_FOLIO',verified_flag:'eq.V'
    };
    const rows=await windowRows(fetcher,signal,air?'faa_oeaaa':'broward_property_transfer_current',{
      ...fields,and:'('+date+'.gte.'+start+','+date+'.lte.'+day+')',order:date+'.desc,'+id+'.asc'
    },id);
    for(const r of rows){
      if(!validDay(r[date])||r[date]<start||r[date]>day)throw Error('Invalid county date');
      if(air){
        if(r.in_broward!==true||!Number.isFinite(r.lat)||!Number.isFinite(r.lon))throw Error('FAA location');
      }else if(r.verification_state!=='VERIFIED'||r.verified_flag!=='V'||r.linkage_method!=='DIRECT_EXACT_FOLIO'||
        r.matched_parcel_count!==1||!['D','EAS'].includes(r.doc_type_code)||!/^[0-9A-Z]{12}$/.test(r.folio_canonical)||
        !Number.isFinite(r.latitude)||!Number.isFinite(r.longitude))throw Error('Unverified property link');
    }
    return {start,day,rows};
  }
  return Object.freeze({fieldRecords,countyRecords,FREE_WEEKLY_ID,FREE_WEEKLY_DISPLAY_NAME,apiBase,cleanQuery,mapSearchUrl,recordUrl,attribution,signupPayload,signupResult,search,subscribe,eventPayload,publicStories});
});
