(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FloridaSignalAnalytics=api.install(root);
})(typeof window!=='undefined'?window:undefined,function(){
  'use strict';
  const ID='G-RZD8DE7F8R',KEY='florida-signal-analytics-consent-v1',ASKED='florida-signal-analytics-asked-v1',LIFETIME=180*86400000;
  const names={'/':'Home','/news/':'News','/development/':'Development','/site-brief/':'Site Brief','/advertise/':'Advertise','/graphics/':'Graphics','/graphics/permits-by-type/':'Graphic: permits by type','/graphics/new-construction/':'Graphic: new construction','/graphics/activity-map/':'Graphic: activity map','/newsletters/':'Newsletters','/newsletters/condo-watch/':'Condo Watch','/research/':'Research','/meetings/':'Meetings','/about/':'About','/search/':'Record search','/map/':'Field map','/privacy/':'Privacy','/fort-lauderdale/':'Research desk','/fort-lauderdale/briefs/':'Public briefs','/fort-lauderdale/neighborhoods/':'Neighborhood map','/fort-lauderdale/broward-record/':'Property records','/fort-lauderdale/graphics/':'Research','/fort-lauderdale/meetings/':'Meetings','/fort-lauderdale/method/':'Sources and method','/fort-lauderdale/storm/':'Weather','/fort-lauderdale/brand/':'Brand kit'};
  const cards=new Set(['application-pulse','trades-pulse','place-lens','high-value','operator-board','records-desk','value-universe','company-lens','meetings-watch','storm-window']);
  function allowedHost(host){return host==='thefloridasignal.com'||host==='www.thefloridasignal.com';}
  function isArticlePath(path){return /^\/news\/fsa_[0-9A-HJKMNP-TV-Z]{26}\/$/.test(String(path));}
  function safePath(path){
    if(Object.hasOwn(names,path)||isArticlePath(path))return path;
    const card=String(path).match(/^\/fort-lauderdale\/share\/([a-z-]+)\.html$/);
    return card&&cards.has(card[1])?path:'/other/';
  }
  function pageInfo(href,referrer=''){
    const u=new URL(href),path=safePath(u.pathname),clean=new URL(path,'https://thefloridasignal.com');
    for(const key of ['utm_source','utm_medium','utm_campaign']){
      const value=u.searchParams.get(key)||'';
      if(/^[a-z][a-z0-9_-]{0,79}$/i.test(value))clean.searchParams.set(key,value);
    }
    let from='';
    try{const r=new URL(referrer);if(/^https?:$/.test(r.protocol))from=allowedHost(r.hostname)?'https://thefloridasignal.com'+safePath(r.pathname):r.origin+'/';}catch(_){}
    const info={page_location:clean.href,page_referrer:from,page_title:'Florida Signal · '+(names[path]||(isArticlePath(path)?'News article':'Research visual'))};
    if(u.searchParams.get('fs_analytics_debug')==='1')info.debug_mode=true;
    return info;
  }
  function consentValue(raw,now=Date.now()){
    try{const value=JSON.parse(raw);if(!value||!['granted','denied'].includes(value.choice)||!Number.isFinite(value.at)||value.at>now+60000)return null;
      // A no has no end date. A yes is only as old as its cookie.
      return value.choice==='denied'||now-value.at<LIFETIME?value.choice:null;}catch(_){return null;}
  }
  // Where a visit has to be asked about first: Europe's rules, and California's wiretap lawsuits over ordinary analytics.
  // The device's time zone is the only location used, and it never leaves the browser.
  function asksFirst(zone){
    return !zone||/^(?:Europe\/|Arctic\/|Atlantic\/(?:Azores|Canary|Faroe|Faeroe|Madeira|Reykjavik)$|Asia\/(?:Nicosia|Famagusta)$|Africa\/Ceuta$|America\/Los_Angeles$|US\/Pacific$|PST8PDT$)/.test(zone);
  }
  // Everyone else is counted unless they said no, closed the earlier notice (which promised that meant no),
  // or their browser sends Global Privacy Control. A saved answer always wins.
  function startingChoice({stored=null,closedAt=0,gpc=false,zone=''}={}){
    if(stored)return stored;
    if(gpc||closedAt>0)return 'denied';
    return asksFirst(zone)?null:'granted';
  }
  function safeEvent(detail,client){
    if(!detail||detail.event==='page_view'||!client)return null;
    const safe=client.eventPayload(detail.event,detail.properties||{});
    if(!safe)return null;
    const properties={};
    for(const key of ['placement','status','section','method','record_type','result_count','promo'])if(Object.hasOwn(safe.properties,key))properties[key]=safe.properties[key];
    return {name:safe.event,properties};
  }
  function install(w){
    // The optional location tool does not initialize tracking, even after consent elsewhere.
    if(w.document?.currentScript?.hasAttribute?.('data-local-only') || /^\/nearby(?:\/|$)/.test(w.location?.pathname||''))return null;
    const d=w.document;
    if(w.self!==w.top)return Object.freeze({isAllowed:()=>false});
    let choice=null,started=false,openedFromSettings=false;
    let stored=null,closedAt=0,zone='';
    try{stored=consentValue(w.localStorage.getItem(KEY));closedAt=Number(w.localStorage.getItem(ASKED))||0;}catch(_){}
    try{zone=w.Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch(_){}
    choice=startingChoice({stored,closedAt,gpc:w.navigator?.globalPrivacyControl===true,zone});
    const info=pageInfo(w.location.href,d.referrer);
    const production=allowedHost(w.location.hostname);
    const denied={analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'};
    let scope;
    function command(){w.dataLayer.push(arguments);}
    // GA's automatic site-search listener can read location.search independently
    // of page_location. Give the tag its own clean document without reader URLs,
    // forms, history changes, map links or an incoming referrer.
    function loadTag(){
      const path='/assets/site-20261129/analytics-scope.html';
      scope=d.createElement('iframe');
      scope.id='fs-analytics-scope';
      // A zero-height viewport counts as a completed scroll in enhanced
      // measurement. Keep this inert frame smaller than its blank document.
      scope.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
      scope.tabIndex=-1;
      scope.inert=true;
      scope.setAttribute('aria-hidden','true');
      scope.title='Website analytics';
      scope.referrerPolicy='no-referrer';
      scope.addEventListener('load',()=>{
        const frame=scope.contentWindow;
        if(choice!=='granted'||!frame||frame.location.href!==w.location.origin+path)return;
        const doc=frame.document;
        if(doc.referrer||doc.title!=='Florida Signal analytics')return;
        frame.dataLayer=w.dataLayer;
        frame.gtag=command;
        const script=doc.createElement('script');
        script.id='fs-google-analytics';
        script.async=true;
        script.src='https://www.googletagmanager.com/gtag/js?id='+ID;
        doc.head.append(script);
      },{once:true});
      scope.src=path;
      d.body.append(scope);
    }
    function start(){
      if(started||choice!=='granted'||!production)return;
      started=true;w['ga-disable-'+ID]=false;
      w.dataLayer=Array.isArray(w.dataLayer)?w.dataLayer:[];w.gtag=command;
      command('consent','default',denied);
      command('consent','update',{...denied,analytics_storage:'granted'});
      command('js',new Date());
      command('config',ID,{...info,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,cookie_expires:LIFETIME/1000,cookie_update:false,cookie_flags:'SameSite=Lax;Secure'});
      command('event','page_view',{...info,send_to:ID});
      loadTag();
    }
    function forgetCookies(){
      for(const cookie of ['_ga','_ga_'+ID.slice(2)])for(const domain of ['',w.location.hostname,'.thefloridasignal.com'])d.cookie=cookie+'=; Max-Age=0; path=/; SameSite=Lax; Secure'+(domain?'; domain='+domain:'');
    }
    const panel=d.createElement('section');panel.hidden=true;panel.className='fs-consent';panel.setAttribute('aria-label','Website analytics');
    panel.innerHTML='<div class="fs-consent-copy"><h2>Can we count your visit?</h2><p>Google Analytics shows us which stories and tools people use. We don’t send it your email, ZIP code or searches. <a href="/privacy/">Privacy details</a></p></div><div class="fs-consent-actions"><button type="button" class="fs-consent-allow">Allow analytics</button><button type="button" class="fs-consent-deny">Only essential</button></div><button type="button" class="fs-consent-close" aria-label="Close analytics choices">×</button>';
    const close=panel.querySelector('.fs-consent-close');
    const settings=d.createElement('button');settings.type='button';settings.className='fs-analytics-settings';settings.textContent='Analytics choices';
    (d.querySelector('.ed-legal')||d.querySelector('footer')||d.body).append(settings);d.body.append(panel);
    function show(fromSettings=false){openedFromSettings=fromSettings;panel.hidden=false;close.hidden=false;if(fromSettings)panel.querySelector('.fs-consent-allow').focus();}
    function hide(){panel.hidden=true;if(openedFromSettings)settings.focus({preventScroll:true});}
    // Only readers who have to be asked first see this, until they answer or close it.
    // It never takes the keyboard, and it waits while someone is typing or has a window open.
    function answered(){try{w.localStorage.setItem(ASKED,String(Date.now()));}catch(_){}}
    function ask(){
      if(choice||!panel.hidden||!production)return;
      try{
        w.localStorage.setItem('fs-can-save','1');w.localStorage.removeItem('fs-can-save');
      }catch(_){return;} // An answer that can't be saved would be asked for on every page.
      if(d.querySelector('dialog[open]')||d.activeElement?.matches?.('input,textarea,select')){w.setTimeout(ask,3000);return;}
      show();
    }
    function choose(next,persist=true){
      choice=next;if(persist)try{w.localStorage.setItem(KEY,JSON.stringify({choice,at:Date.now()}));}catch(_){}
      hide();
      if(choice==='granted')start();
      else{
        w['ga-disable-'+ID]=true;
        if(scope?.contentWindow)scope.contentWindow['ga-disable-'+ID]=true;
        scope?.remove();
        forgetCookies();
      }
      d.dispatchEvent(new CustomEvent('fs-analytics-consent',{detail:{granted:choice==='granted'}}));
      if(choice==='denied'&&started)w.location.reload();
    }
    settings.addEventListener('click',()=>show(true));close.addEventListener('click',()=>{if(!choice)answered();hide();});
    panel.querySelector('.fs-consent-allow').addEventListener('click',()=>choose('granted'));
    panel.querySelector('.fs-consent-deny').addEventListener('click',()=>choose('denied'));
    panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();if(!choice)answered();hide();}});
    d.addEventListener('fs-analytics',event=>{
      if(choice!=='granted'||!started)return;
      const safe=safeEvent(event.detail,w.FloridaSignalClient);if(safe)command('event',safe.name,{...safe.properties,...info,send_to:ID});
    });
    w.addEventListener('storage',event=>{if(event.key===KEY){const next=consentValue(event.newValue);if(next)choose(next,false);else if(started)choose('denied',false);else{choice=null;hide();}}});
    // Measure the reader's choice, never the external URL or a checkout result.
    // Do not send addresses, record IDs, button text or account information.
    function interaction(name, properties={}){
      if(choice==='granted'&&started)command('event',name,{...properties,...info,send_to:ID});
    }
    function researchView(value){
      if(['all','agents','developers','brokers','contractors','design','land-use'].includes(value))
        interaction('research_view',{view_name:value});
    }
    // Which button was used, from a fixed list. Never its address, text or anything typed near it.
    const CALLS=new Set(['header','menu','footer','top','top-letter','week','maps','partner','advertise']);
    const TOOL=['/research/','/search/','/nearby/','/meetings/','/development/','/fort-lauderdale/neighborhoods/'];
    d.addEventListener('submit',e=>{
      const form=e.target;
      if(form.matches?.('form[action^="/research/"]'))interaction('property_lookup',{form_name:form.closest('header,dialog')?'menu':form.closest('main')&&w.location.pathname==='/'?'homepage':'intelligence'});
    });
    d.addEventListener('click',e=>{
      const el=e.target.closest?.('a,button');
      if(!el)return;
      const call=el.closest('[data-call]')?.dataset.call,path=el.matches('a[href^="/"]')?new URL(el.href).pathname:'';
      if(el.closest('.sponsor'))interaction('sponsor_click');
      else if(CALLS.has(call))interaction('cta_click',{cta_name:call});
      if(path==='/site-brief/')interaction('site_brief_click');
      const net=el.closest('.share')&&el.dataset.net;
      if(['x','facebook','linkedin','email','copy','native','download'].includes(net))interaction('share',{method:net,content_type:['story','graphic','view'].includes(el.closest('.share').dataset.share)?el.closest('.share').dataset.share:'other'});
      if(el.closest('.ed-panel,#ed-menu')&&TOOL.includes(path))interaction('tool_menu_click',{tool_path:path});
      if(el.matches('.meet-watch,.tk-watch'))interaction('meeting_watch_click');
      if(el.matches('a[href^="https://buy.stripe.com/"]:not([data-offer="condo-watch"])'))interaction('trial_link_click');
      else if(el.matches('a[href^="https://billing.stripe.com/"]'))interaction('manage_subscription_click');
      else if(el.matches('#ra-professions button'))researchView(el.value);
      else if(el.matches('#broward-map [data-mode="all"]'))interaction('permit_heat_click');
    });
    d.addEventListener('change',e=>{
      if(e.target.id==='ra-view')researchView(e.target.value);
      else if(e.target.matches('#ra-lines,#ra-parcel-lines,[data-frame-lines],[data-lines],[data-record-lines]'))
        interaction('neighborhood_lines',{layer_state:e.target.checked?'on':'off'});
    });
    panel.hidden=true;
    start();
    if(!choice&&production)w.setTimeout?.(ask,1200);
    return Object.freeze({isAllowed:()=>choice==='granted'});
  }
  return Object.freeze({ID,KEY,LIFETIME,allowedHost,safePath,pageInfo,consentValue,asksFirst,startingChoice,safeEvent,install});
});
