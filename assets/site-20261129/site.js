(() => {
  'use strict';
  const C=window.FloridaSignalClient;
  const $=(q,r=document)=>r.querySelector(q), $$=(q,r=document)=>[...r.querySelectorAll(q)];
  const base=C.apiBase(location.hostname), isPublic=/(^|\.)thefloridasignal\.com$/i.test(location.hostname);
  function track(name,properties={}) {
    const payload=C.eventPayload(name,properties,location.pathname,matchMedia('(max-width:850px)').matches);
    if(!payload)return;
    document.dispatchEvent(new CustomEvent('fs-analytics',{detail:payload}));
    if(!isPublic)return; // Local QA never writes to production analytics.
    if(Array.isArray(window.dataLayer))window.dataLayer.push({event:name,...payload.properties});
    try {
      const body=JSON.stringify(payload);
      if(navigator.sendBeacon?.(base+'/api/events',new Blob([body],{type:'application/json'})))return;
      fetch(base+'/api/events',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true,credentials:'omit'}).catch(()=>{});
    } catch(_) { /* Measurement must not block the reader. */ }
  }
  const placement=el=>el.closest('#mobile-menu')?'mobile_menu':el.closest('header.site-header')?'header':el.closest('footer')?'footer':'main';
  let utm=C.attribution(location.search);
  try {
    const saved=JSON.parse(localStorage.getItem('florida-signal-public-attribution')||'null');
    if(saved&&saved.expires>Date.now())utm=C.attribution(new URLSearchParams(saved.values).toString());
    else if(Object.values(utm).some(Boolean))localStorage.setItem('florida-signal-public-attribution',JSON.stringify({values:utm,expires:Date.now()+30*86400000}));
  }catch(_){}
  const menu=$('#mobile-menu'),toggle=$('#menu-toggle');
  function closeMenu(focus=false){if(!menu)return;menu.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','Open navigation');if(focus)toggle.focus();}
  function sizeMenu(){if(menu&&!menu.hidden)menu.style.setProperty('--menu-top',Math.max(0,menu.getBoundingClientRect().top)+'px');}
  toggle?.addEventListener('click',()=>{if(toggle.getAttribute('aria-expanded')==='true')return closeMenu();menu.hidden=false;toggle.setAttribute('aria-expanded','true');toggle.setAttribute('aria-label','Close navigation');sizeMenu();});
  window.addEventListener('resize',sizeMenu);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('dialog[open]')&&!menu?.hidden)closeMenu(true);});
  const dialog=$('#signup-dialog'),form=$('#signup-form'),emailStep=$('#email-step'),zipStep=$('#zip-step'),email=$('#signup-email'),zip=$('#signup-zip'),status=$('#signup-status'),submit=$('#zip-step button[type=submit]');
  let returnFocus=null,busy=false,complete=false;
  function openSignup(trigger){
    returnFocus=menu?.contains(trigger)?toggle:trigger;closeMenu();
    if(!busy&&!complete){form.reset();emailStep.hidden=false;zipStep.hidden=true;email.required=true;zip.required=false;status.textContent='';status.classList.remove('status-error');submit.disabled=false;submit.textContent='Join The Florida Lede →';}
    $('#signup-context').textContent='The Florida Lede · Free newsletter';
    dialog.showModal();(complete?$('.close-dialog',dialog):zipStep.hidden?email:zip).focus();
  }
  dialog?.addEventListener('close',()=>{(returnFocus?.getClientRects().length?returnFocus:toggle)?.focus();});
  document.addEventListener('click',e=>{
    const el=e.target.closest('button,a');if(!el)return;
    if(el.hasAttribute('data-signup')){track('newsletter_cta',{placement:placement(el)});openSignup(el);}
    if(el.hasAttribute('data-close'))el.closest('dialog').close();
    if(el.matches('a[href^="mailto:"]'))track(el.getAttribute('href').includes('sample')?'sample_request':'contact_email_click',{placement:placement(el)});
    if(['/map/','/search/','/research/'].includes(el.getAttribute('href')))track('tool_open',{section:el.getAttribute('href').replaceAll('/',''),placement:placement(el)});
  });
  dialog?.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  document.addEventListener('invalid',e=>{if(e.target.closest('#signup-form'))track('signup_validation_error',{section:e.target===email?'email':'zip',status:'native_validation'});},true);
  $('#signup-back')?.addEventListener('click',()=>{if(busy||complete)return;zip.required=false;email.required=true;emailStep.hidden=false;zipStep.hidden=true;status.textContent='';email.focus();});
  form?.addEventListener('submit',async e=>{
    e.preventDefault();if(busy||complete||!form.reportValidity())return;
    if(zipStep.hidden){track('signup_email_step');emailStep.hidden=true;email.required=false;zipStep.hidden=false;zip.required=true;zip.focus();return;}
    let payload;
    try{payload=C.signupPayload({email:email.value,zip:zip.value,interests:$$('input[name=topic]:checked',form).map(x=>x.value),company_website:form.elements.company_website.value},utm);}
    catch(err){status.textContent=err.message;status.classList.add('status-error');$('details',form).open=true;$('input[name=topic]',form).focus();track('signup_validation_error',{section:'topics',status:'required_topic'});return;}
    busy=true;submit.disabled=true;$('#signup-back').disabled=true;submit.textContent='Saving…';status.classList.remove('status-error');status.textContent='Saving your signup…';track('newsletter_submit');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
      const result=await C.subscribe(fetch,base,payload,controller.signal);complete=true;status.textContent=result.message;submit.textContent='Signup saved ✓';form.reset();track('newsletter_signup_saved',{status:result.status});
    }catch(err){status.classList.add('status-error');status.textContent=err.name==='AbortError'?'We could not confirm whether your signup was saved. Try again, or email desk@thefloridasignal.com for help.':err.message;submit.disabled=false;submit.textContent='Try again →';track('newsletter_error',{status:'api_error'});}
    finally{clearTimeout(timer);busy=false;$('#signup-back').disabled=complete;}
  });
  function el(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;}
  function date(value){if(!/^\d{4}-\d{2}-\d{2}/.test(value||''))return 'date not supplied';const d=new Date(value.slice(0,10)+'T12:00:00Z');return Number.isNaN(d.valueOf())?'date not supplied':d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'America/New_York'});}
  let version=0,recordController=null;
  const recordForm=$('#record-search'),query=$('#record-query'),results=$('#search-results'),resultStatus=$('#results-status');
  async function searchRecords(){
    const current=++version;recordController?.abort();recordController=null;results.replaceChildren();
    const q=C.cleanQuery(query.value);
    if(q.length<2){resultStatus.textContent='Enter at least two characters to search the public record.';return;}
    recordController=new AbortController();const controller=recordController,timer=setTimeout(()=>controller.abort(),8000);
    resultStatus.textContent='Searching the public record…';resultStatus.classList.remove('status-error');
    $('#full-map-link').href='/fort-lauderdale/neighborhoods/?q='+encodeURIComponent(q);
    try{
      const rows=await C.search(fetch,q,controller.signal,$('#search-field').value);if(current!==version)return;
      for(const r of rows){
        const article=el('article','','record-item'),body=el('div',''),label=el('p','Permit application · '+date(r.applied_date),'eyebrow'),h=el('h2','');
        const link=el('a',r.address||r.permit_number);link.href='/fort-lauderdale/neighborhoods/?permit='+encodeURIComponent(r.permit_number);h.append(link);
        const summary=el('p',r.description||r.permit_type||'Open the source record for scope.');
        const meta=el('p',[r.permit_number,r.contractor_name,r.status].filter(Boolean).join(' · '),'meta');
        const stage=el('p',r.issued_date?'Issue date recorded: '+date(r.issued_date)+'. Check the city record for subsequent status.':'No issue date in this result. Check the city record for current status.','small');
        const actions=el('div','','record-actions'),source=el('a','Open in the field map →','text-link');source.href=link.href;const city=el('a','City permit portal ↗','text-link');city.href='https://aca3.accela.com/FTL';city.target='_blank';city.rel='noopener';actions.append(source,city);body.append(label,h,summary,meta,stage,actions);article.append(body);
        if(r.valuation!==null&&r.valuation!==''&&Number.isFinite(Number(r.valuation))){const value=el('div',new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(Number(r.valuation)),'record-value');value.append(el('p','Declared job value'));article.append(value);}
        results.append(article);
      }
      resultStatus.textContent=rows.length?(rows.length===24?'Showing up to 24 matching records. Narrow your search for more specific results.':rows.length+' matching '+(rows.length===1?'record.':'records.')):'No matches returned by the available record service. This does not establish that no filing exists.';
      track('record_search',{record_type:'permit',result_count:rows.length,status:'available'});
    }catch(err){if(current!==version)return;resultStatus.textContent='The public record search is temporarily unavailable. Please try again or use the full field map below.';resultStatus.classList.add('status-error');track('record_search',{record_type:'permit',status:'unavailable'});}
    finally{clearTimeout(timer);}
  }
  recordForm?.addEventListener('submit',e=>{e.preventDefault();searchRecords();});
  if(recordForm){const params=new URLSearchParams(location.search);query.value=params.get('q')?.slice(0,80)||'';const field=params.get('field');if(['address','permit_number','contractor_name','description'].includes(field))$('#search-field').value=field;else if(/^(BLD|PLB|PXA|ELE|MEC|FIR)[A-Z0-9_.-]+$/i.test(query.value))$('#search-field').value='permit_number';if(query.value)searchRecords();}
  const map=$('#live-map'),mapForm=$('#map-search');
  function mapSearch(value){const q=String(value||'').trim().slice(0,80);map.src='/fort-lauderdale/neighborhoods/?embed=map'+(q?'&q='+encodeURIComponent(q):'')+'#full-map';}
  mapForm?.addEventListener('submit',e=>{e.preventDefault();mapSearch($('#map-query').value);track('map_search',{section:'map'});});
  if(map){const q=new URLSearchParams(location.search).get('q');if(q){$('#map-query').value=q.slice(0,80);mapSearch(q);}}
  const news=$('#news-items');
  if(news){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
    fetch(base+'/api/cms',{headers:{Accept:'application/json'},credentials:'omit',signal:controller.signal}).then(r=>{if(!r.ok)throw new Error();return r.json();}).then(payload=>{
      const stories=C.publicStories(payload);
      for(const s of stories){const article=el('article','','story-row'),body=el('div',''),category=el('p',s.category||'Public brief','eyebrow'),h=el('h2',''),link=el('a',s.title);link.href='/fort-lauderdale/briefs/?story='+encodeURIComponent(s.id);h.append(link);body.append(category,h,el('p',String(s.summary||'')),el('p','Published '+date(s.published_at),'meta'));article.append(body);news.append(article);}
      $('#news-status').textContent=stories.length?stories.length+' public '+(stories.length===1?'brief.':'briefs.'):'No public briefs are available here yet. Explore the research tools below, or join The Florida Lede for updates.';
    }).catch(()=>{$('#news-status').textContent='Public briefs are temporarily unavailable. Explore the research tools below, or check back later.';}).finally(()=>clearTimeout(timer));
  }
  const clock=$('[data-source-clock]');
  if(clock){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);fetch(base+'/api/data-health',{signal:controller.signal,credentials:'omit'}).then(r=>{if(!r.ok)throw new Error();return r.json();}).then(payload=>{const p=Array.isArray(payload.sources)&&payload.sources.find(s=>s.id==='permits');const raw=p?.event_through;if(!raw)return;const state=/^(stale|delayed|unavailable|error|unverified|suppressed)$/.test(p.status)?p.status+', ':'';clock.replaceChildren(el('span','Permit applications: '+state+'source events through '+date(String(raw))+'. Refresh times are separate from filing dates. '));const a=el('a','Check coverage and source dates →');a.href='/fort-lauderdale/method/#source-health';clock.append(a);}).catch(()=>{clock.prepend(el('span','Source-event clock unavailable. '));}).finally(()=>clearTimeout(timer));}
  $('#share-site')?.addEventListener('click',async()=>{
    const payload={title:'Florida Signal',text:'Development intelligence for Broward County. Join The Florida Lede.',url:'https://thefloridasignal.com/?utm_source=share&utm_medium=referral&utm_campaign=reader'};
    try{if(navigator.share){await navigator.share(payload);track('share_click',{method:'native'});$('#share-status').textContent='Thanks for sharing Florida Signal.';}else{await navigator.clipboard.writeText(payload.url);track('share_click',{method:'copy'});$('#share-status').textContent='Florida Signal link copied.';}}
    catch(err){if(err.name!=='AbortError')$('#share-status').textContent='Share thefloridasignal.com with someone who follows Broward.';}
  });
  track('page_view');
})();
