(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FloridaSignalAnalytics=api.install(root);
})(typeof window!=='undefined'?window:undefined,function(){
  'use strict';
  const ID='G-RZD8DE7F8R',KEY='florida-signal-analytics-consent-v1',LIFETIME=180*86400000;
  const names={'/':'Home','/news/':'News','/newsletters/':'Newsletters','/newsletters/condo-watch/':'Condo Watch','/newsletters/development-watch/':'Development Watch','/research/':'Research','/about/':'About','/search/':'Record search','/map/':'Field map','/privacy/':'Privacy','/fort-lauderdale/':'Research desk','/fort-lauderdale/briefs/':'Public briefs','/fort-lauderdale/neighborhoods/':'Neighborhood map','/fort-lauderdale/broward-record/':'Property records','/fort-lauderdale/graphics/':'Data Room','/fort-lauderdale/meetings/':'Meetings','/fort-lauderdale/method/':'Sources and method','/fort-lauderdale/storm/':'Weather','/fort-lauderdale/brand/':'Brand kit'};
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
    try{const value=JSON.parse(raw);return value&&['granted','denied'].includes(value.choice)&&Number.isFinite(value.at)&&value.at<=now+60000&&now-value.at<LIFETIME?value.choice:null;}catch(_){return null;}
  }
  function safeEvent(detail,client){
    if(!detail||detail.event==='page_view'||!client)return null;
    const safe=client.eventPayload(detail.event,detail.properties||{});
    if(!safe)return null;
    const properties={};
    for(const key of ['placement','status','section','method','record_type','result_count'])if(Object.hasOwn(safe.properties,key))properties[key]=safe.properties[key];
    return {name:safe.event,properties};
  }
  function install(w){
    const d=w.document;
    if(w.self!==w.top)return Object.freeze({isAllowed:()=>false});
    let choice=null,started=false,openedFromSettings=false;
    try{choice=consentValue(w.localStorage.getItem(KEY));}catch(_){}
    const info=pageInfo(w.location.href,d.referrer);
    const production=allowedHost(w.location.hostname);
    const denied={analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'};
    function command(){w.dataLayer.push(arguments);}
    function start(){
      if(started||choice!=='granted'||!production)return;
      started=true;w['ga-disable-'+ID]=false;
      w.dataLayer=Array.isArray(w.dataLayer)?w.dataLayer:[];w.gtag=command;
      command('consent','default',denied);
      command('consent','update',{...denied,analytics_storage:'granted'});
      command('js',new Date());
      command('config',ID,{...info,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,cookie_expires:LIFETIME/1000,cookie_update:false,cookie_flags:'SameSite=Lax;Secure'});
      command('event','page_view',{...info,send_to:ID});
      const script=d.createElement('script');script.id='fs-google-analytics';script.async=true;script.src='https://www.googletagmanager.com/gtag/js?id='+ID;d.head.append(script);
    }
    function forgetCookies(){
      for(const cookie of ['_ga','_ga_'+ID.slice(2)])for(const domain of ['',w.location.hostname,'.thefloridasignal.com'])d.cookie=cookie+'=; Max-Age=0; path=/; SameSite=Lax; Secure'+(domain?'; domain='+domain:'');
    }
    const panel=d.createElement('section');panel.hidden=true;panel.className='fs-consent';panel.setAttribute('aria-label','Website analytics');
    panel.innerHTML='<div class="fs-consent-copy"><h2>Help us make Florida Signal more useful.</h2><p>May we use Google Analytics to understand visits and newsletter signups? We keep email addresses, ZIP codes and search text out of analytics. <a href="/privacy/">Privacy details</a></p></div><div class="fs-consent-actions"><button type="button" class="fs-consent-allow">Allow analytics</button><button type="button" class="fs-consent-deny">Only essential</button></div><button type="button" class="fs-consent-close" aria-label="Close analytics choices">×</button>';
    const close=panel.querySelector('.fs-consent-close');
    const settings=d.createElement('button');settings.type='button';settings.className='fs-analytics-settings';settings.textContent='Analytics choices';
    (d.querySelector('footer')||d.body).append(settings);d.body.append(panel);
    function show(fromSettings=false){openedFromSettings=fromSettings;panel.hidden=false;close.hidden=false;if(fromSettings)panel.querySelector('.fs-consent-allow').focus();}
    function hide(){panel.hidden=true;if(openedFromSettings)settings.focus({preventScroll:true});}
    function choose(next,persist=true){
      choice=next;if(persist)try{w.localStorage.setItem(KEY,JSON.stringify({choice,at:Date.now()}));}catch(_){}
      hide();
      if(choice==='granted')start();
      else{w['ga-disable-'+ID]=true;forgetCookies();}
      d.dispatchEvent(new CustomEvent('fs-analytics-consent',{detail:{granted:choice==='granted'}}));
      if(choice==='denied'&&started)w.location.reload();
    }
    settings.addEventListener('click',()=>show(true));close.addEventListener('click',hide);
    panel.querySelector('.fs-consent-allow').addEventListener('click',()=>choose('granted'));
    panel.querySelector('.fs-consent-deny').addEventListener('click',()=>choose('denied'));
    panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();hide();}});
    d.addEventListener('fs-analytics',event=>{
      if(choice!=='granted'||!started)return;
      const safe=safeEvent(event.detail,w.FloridaSignalClient);if(safe)command('event',safe.name,{...safe.properties,...info,send_to:ID});
    });
    w.addEventListener('storage',event=>{if(event.key===KEY){const next=consentValue(event.newValue);if(next)choose(next,false);else if(started)choose('denied',false);else{choice=null;hide();}}});
    panel.hidden=true;
    start();
    return Object.freeze({isAllowed:()=>choice==='granted'});
  }
  return Object.freeze({ID,KEY,LIFETIME,allowedHost,safePath,pageInfo,consentValue,safeEvent,install});
});
