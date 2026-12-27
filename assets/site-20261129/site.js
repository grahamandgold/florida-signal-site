(() => {
  'use strict';
  const C=window.FloridaSignalClient;
  const $=(q,r=document)=>r.querySelector(q), $$=(q,r=document)=>[...r.querySelectorAll(q)];
  const base=C.apiBase(location.hostname), isPublic=/(^|\.)thefloridasignal\.com$/i.test(location.hostname);
  function track(name,properties={}) {
    if(!window.FloridaSignalAnalytics?.isAllowed())return;
    const payload=C.eventPayload(name,properties,location.pathname,matchMedia('(max-width:850px)').matches);
    if(!payload)return;
    document.dispatchEvent(new CustomEvent('fs-analytics',{detail:payload}));
    if(!isPublic)return; // Local QA never writes to production analytics.
    try {
      const body=JSON.stringify(payload);
      fetch(base+'/api/events',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true,credentials:'omit'}).catch(()=>{});
    } catch(_) { /* Measurement must not block the reader. */ }
  }
  document.addEventListener('fs-analytics-consent',e=>{if(e.detail?.granted)track('page_view');});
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
    if(!busy&&!complete){form.reset();emailStep.hidden=false;zipStep.hidden=true;email.required=true;zip.required=false;status.textContent='';status.classList.remove('status-error');submit.disabled=false;submit.textContent='Get the free newsletter';}
    dialog.showModal();(complete?$('.close-dialog',dialog):zipStep.hidden?email:zip).focus();
  }
  dialog?.addEventListener('close',()=>{(returnFocus?.getClientRects().length?returnFocus:toggle)?.focus();});
  document.addEventListener('click',e=>{
    const el=e.target.closest('button,a');if(!el)return;
    if(el.hasAttribute('data-signup')){track('newsletter_cta',{placement:placement(el)});openSignup(el);}
    if(el.hasAttribute('data-close'))el.closest('dialog').close();
    if(el.matches('a[href^="mailto:"]'))track(el.getAttribute('href').includes('sample')?'sample_request':'contact_email_click',{placement:placement(el)});
    if(el.hasAttribute('data-research-open')||['/map/','/search/','/research/'].includes(el.getAttribute('href')))track('tool_open',{section:el.hasAttribute('data-research-open')?'research':el.getAttribute('href').replaceAll('/',''),placement:placement(el)});
  });
  dialog?.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  document.addEventListener('invalid',e=>{if(e.target.closest('#signup-form'))track('signup_validation_error',{section:e.target===email?'email':'zip',status:'native_validation'});},true);
  $('#signup-back')?.addEventListener('click',()=>{if(busy||complete)return;zip.required=false;email.required=true;emailStep.hidden=false;zipStep.hidden=true;status.textContent='';email.focus();});
  form?.addEventListener('submit',async e=>{
    e.preventDefault();if(busy||complete||!form.reportValidity())return;
    if(zipStep.hidden){track('signup_email_step');emailStep.hidden=true;email.required=false;zipStep.hidden=false;zip.required=true;zip.focus();return;}
    let payload;
    try{payload=C.signupPayload({email:email.value,zip:zip.value,interests:$$('input[name=topic]:checked',form).map(x=>x.value),company_website:form.elements.company_website.value,next:$('#signup-next',form)?.value},utm);}
    catch(err){status.textContent=err.message;status.classList.add('status-error');$('details',form).open=true;$('input[name=topic]',form).focus();track('signup_validation_error',{section:'topics',status:'required_topic'});return;}
    busy=true;submit.disabled=true;$('#signup-back').disabled=true;submit.textContent='Saving…';status.classList.remove('status-error');status.textContent='Saving your signup…';track('newsletter_submit');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
      const result=await C.subscribe(fetch,base,payload,controller.signal);complete=true;status.textContent=result.message;submit.textContent='Signup saved';form.reset();track('newsletter_signup_saved',{status:result.status});
    }catch(err){status.classList.add('status-error');status.textContent=err.name==='AbortError'?'We could not confirm whether your signup was saved. Try again, or email desk@thefloridasignal.com for help.':err.message;submit.disabled=false;submit.textContent='Try again';track('newsletter_error',{status:'api_error'});}
    finally{clearTimeout(timer);busy=false;$('#signup-back').disabled=complete;}
  });
  // front.js reports its own actions through the same consent check.
  document.addEventListener('fs-track',e=>track(e.detail.name,e.detail.properties));
  // An email typed on the page carries into the signup, which then asks for the ZIP code.
  document.addEventListener('fs-signup',e=>{
    openSignup(e.detail.from);if(busy||complete)return;
    email.value=e.detail.email;track('newsletter_cta',{placement:'main'});
    if(!email.checkValidity())return;
    track('signup_email_step');emailStep.hidden=true;email.required=false;zipStep.hidden=false;zip.required=true;zip.focus();
  });
  track('page_view');
})();
