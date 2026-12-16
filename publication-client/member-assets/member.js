(() => {
  'use strict';
  const $=q=>document.querySelector(q), status=$('#member-status');
  const local=['127.0.0.1','localhost'].includes(location.hostname);
  const base=local?location.origin:'https://api.thefloridasignal.com';
  let csrf='', mode='sign-in', busy=false, hiddenInterestIds=[],initialInterestIds=[];
  const products={'broward-lede':'The Broward Lede · Free weekly briefing','condo-watch':'Condo Watch · Professional newsletter interest'};
  function message(text,error=false){status.textContent=text;status.dataset.error=String(error);}
  function text(tag,value){const el=document.createElement(tag);el.textContent=value;return el;}
  async function api(path,method='GET',data){
    const headers={};if(method!=='GET'){headers['Content-Type']='application/json';headers['X-CSRF-Token']=csrf;}
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
    let response;
    try{response=await fetch(base+'/api/member/'+path,{method,headers,credentials:'include',cache:'no-store',signal:controller.signal,
      ...(data!==undefined?{body:JSON.stringify(data)}:{})});}catch(error){throw Error(error.name==='AbortError'?'We could not confirm that action. Please try again shortly.':'My Signal could not connect. Please try again shortly.');}finally{clearTimeout(timeout);}
    let result;try{result=await response.json();}catch(_){throw Error('My Signal is temporarily unavailable. Please try again shortly.');}
    if(!response.ok){if(response.status===401&&path!=='session'){showLogin();$('#member-email-form').hidden=false;$('#member-code-form').hidden=true;try{await api('session');}catch(_){}}throw Error(result.error||'That action could not be completed.');}
    if(result.csrf)csrf=result.csrf;
    return result;
  }
  async function action(button,fn){
    if(busy){if(button instanceof HTMLInputElement&&button.type==='checkbox')button.checked=!button.checked;return;}busy=true;button.disabled=true;
    try{await fn();}catch(error){message(error.message,true);}finally{busy=false;button.disabled=false;}
  }
  function showLogin(){
    $('#account-panel').hidden=true;
    for (const selector of ['#account-greeting','#account-email','#member-interests','#member-saved',
                            '#member-newsletters','#member-access','#member-archive','#billing-status']) {
      $(selector).replaceChildren();
    }
    $('#display-name').value='';
    $('#member-code').value='';
    $('#signed-in-ack').checked=false;
    initialInterestIds=[];hiddenInterestIds=[];
    $('.member-intro').hidden=false;
    $('#sign-in-panel').hidden=false;
  }
  function selectMode(value){mode=value;$('#choose-sign-in').setAttribute('aria-pressed',String(mode==='sign-in'));$('#choose-create').setAttribute('aria-pressed',String(mode==='create'));$('#account-ack-label').hidden=mode!=='create';$('#account-ack').required=mode==='create';$('#sign-in-heading').textContent=mode==='create'?'Make room for what matters.':'Welcome back.';$('#email-submit').textContent=mode==='create'?'Create free account →':'Send sign-in code →';$('#member-email-form').hidden=false;$('#member-code-form').hidden=true;message('');}
  const menuToggle=$('#menu-toggle'),mobileMenu=$('#mobile-menu');
  if(menuToggle&&mobileMenu){function closeNavigation(){mobileMenu.hidden=true;menuToggle.setAttribute('aria-expanded','false');menuToggle.setAttribute('aria-label','Open navigation');}menuToggle.addEventListener('click',()=>{if(!mobileMenu.hidden)return closeNavigation();mobileMenu.style.top=Math.round($('.site-header').getBoundingClientRect().bottom)+'px';mobileMenu.hidden=false;menuToggle.setAttribute('aria-expanded','true');menuToggle.setAttribute('aria-label','Close navigation');});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!mobileMenu.hidden){closeNavigation();menuToggle.focus();}});}
  $('#choose-sign-in').addEventListener('click',()=>selectMode('sign-in'));
  $('#choose-create').addEventListener('click',()=>selectMode('create'));
  $('#member-email-form').addEventListener('submit',event=>{event.preventDefault();action($('#email-submit'),async()=>{
    const result=await api('start','POST',{email:$('#member-email').value,mode,accept_account_terms:$('#account-ack').checked});
    message(result.message);$('#member-email-form').hidden=true;$('#member-code-form').hidden=false;$('#member-code').focus();
  });});
  $('#member-code-form').addEventListener('submit',event=>{event.preventDefault();action($('#code-submit'),async()=>{await api('verify','POST',{code:$('#member-code').value});$('#member-code').value='';await account();message('You’re signed in.');$('#account-greeting').setAttribute('tabindex','-1');$('#account-greeting').focus();});});
  $('#use-another-email').addEventListener('click',()=>{selectMode(mode);$('#member-code').value='';$('#member-email').focus();});
  $('#member-logout').addEventListener('click',()=>action($('#member-logout'),async()=>{await api('logout','POST',{});csrf='';$('#member-email-form').reset();showLogin();selectMode('sign-in');await bootstrap();message('You’re signed out.');}));
  $('#member-terms-form').addEventListener('submit',event=>{event.preventDefault();action(event.submitter,async()=>{await api('terms','POST',{accept_account_terms:$('#signed-in-ack').checked});await account();message('Your free account is ready.');});});
  $('#member-profile-form').addEventListener('submit',event=>{event.preventDefault();action(event.submitter,async()=>{await api('profile','PATCH',{display_name:$('#display-name').value});await account();message('Your name is saved.');});});
  $('#member-interests-form').addEventListener('submit',event=>{event.preventDefault();action(event.submitter,async()=>{const changes=[...document.querySelectorAll('input[name=member-interest]')].filter(i=>i.checked!==initialInterestIds.includes(i.value)).map(i=>({term_id:i.value,selected:i.checked}));await api('interests','PUT',{changes});for(const c of changes)initialInterestIds=c.selected?[...new Set([...initialInterestIds,c.term_id])]:initialInterestIds.filter(id=>id!==c.term_id);message('Your interests are saved. They help us tailor future coverage.');});});
  async function account(){
    const a=await api('account');$('.member-intro').hidden=true;$('#sign-in-panel').hidden=true;$('#account-panel').hidden=false;$('#account-email').textContent=a.email;$('#member-terms-form').hidden=!a.requires_terms;$('#account-grid').hidden=!!a.requires_terms;
    if(a.requires_terms){$('#account-greeting').textContent='One more step.';return;}
    $('#display-name').value=a.profile.display_name;$('#account-greeting').textContent=a.profile.display_name?'Welcome, '+a.profile.display_name+'.':'Welcome.';
    const interests=$('#member-interests');interests.replaceChildren();
    initialInterestIds=a.interests.slice();const visible=a.terms.filter(t=>t.kind!=='newsletter');hiddenInterestIds=a.interests.filter(id=>!visible.some(t=>t.term_id===id));
    const groups=[['Places',new Set(['county','municipality','region','area','neighborhood','district','corridor'])],['Topics',new Set(['topic'])],['Professional interests',new Set(['industry'])]];
    const used=new Set();
    for(const [labelText,kinds] of groups){const details=document.createElement('details');details.open=['Places','Topics'].includes(labelText);details.append(text('summary',labelText));for(const term of visible.filter(t=>kinds.has(t.kind))){used.add(term.term_id);const label=text('label','');label.className='member-check';const input=document.createElement('input');input.type='checkbox';input.name='member-interest';input.value=term.term_id;input.checked=a.interests.includes(term.term_id);label.append(input,text('span',term.label));details.append(label);}if(details.children.length>1)interests.append(details);}
    for(const term of visible.filter(t=>!used.has(t.term_id))){const label=text('label','');label.className='member-check';const input=document.createElement('input');input.type='checkbox';input.name='member-interest';input.value=term.term_id;input.checked=a.interests.includes(term.term_id);label.append(input,text('span',term.label));interests.append(label);}
    const saved=$('#member-saved');saved.replaceChildren();$('#saved-empty').hidden=!!a.saved.length;
    for(const item of a.saved){const li=text('li',''),link=text('a',item.label);if(!/^\/news\/fsa_[0-9A-HJKMNP-TV-Z]{26}\/$/.test(item.url))continue;link.href=item.url;const remove=text('button','Remove');remove.type='button';remove.setAttribute('aria-label','Remove '+item.label+' from saved research');remove.addEventListener('click',()=>action(remove,async()=>{await api('saved','DELETE',{entity_id:item.entity_id});await account();message('Research removed from your saved list.');}));li.append(link,remove);saved.append(li);}
    const newsletters=$('#member-newsletters');newsletters.replaceChildren();
    for(const [key,labelText] of Object.entries(products)){const label=text('label','');label.className='member-check';const input=document.createElement('input');input.type='checkbox';input.checked=a.newsletters.some(n=>n.product_key===key&&n.requested);const copy=text('span',''),savedState=text('small',a.newsletters.some(n=>n.product_key===key)?'Saved':'');savedState.className='member-save-state';copy.append(text('span',labelText),savedState);label.append(input,copy);newsletters.append(label);input.addEventListener('change',()=>{const wanted=input.checked;action(input,async()=>{try{const r=await api('newsletters','PUT',{product_key:key,requested:wanted});message(r.message);savedState.textContent='Saved';}catch(error){input.checked=!wanted;savedState.textContent='Change not saved';throw error;}});});}
    const access=$('#member-access');access.replaceChildren();
    const active=a.access.filter(x=>x.active&&Date.parse(x.valid_until)>Date.now()&&Date.now()-Date.parse(x.checked_at)<3600000);
    access.append(text('p',active.length?active.map(x=>({'condo-watch':'Condo Watch','pre-application-watch':'Pre-Application Watch','development-watch':'Development Watch'}[x.product_key] || 'Professional report')).join(' · '):'Your professional access will appear here when a subscription is active.'));
    const billing=await api('billing');$('#billing-status').textContent=billing.message;
    if(billing.account_url && /^https:\/\/floridasignal\.memberful\.com\//.test(billing.account_url)){const link=text('a','Manage billing in Memberful →');link.href=billing.account_url;link.rel='noopener';link.target='_blank';$('#billing-status').append(document.createElement('br'),link);}
    const archive=await api('archive');const archiveList=$('#member-archive');archiveList.replaceChildren();for(const item of archive.items){const li=text('li',''),link=text('a',item.title);link.href=base+'/api/member/download/'+encodeURIComponent(item.item_id);li.append(link);archiveList.append(li);}
    const intent=new URL(location.href).searchParams.get('save');if(intent&&/^fsa_[0-9A-HJKMNP-TV-Z]{26}$/.test(intent)){await api('saved','POST',{entity_id:intent});const u=new URL(location.href);u.searchParams.delete('save');history.replaceState(null,'',u);await account();message('Story saved to My Signal.');}
  }
  async function bootstrap(){
    try{const session=await api('session');if(session.preview)$('#preview-note').hidden=false;if(session.authenticated){await account();message('');}else{showLogin();message('');if(session.code_requested){$('#member-email-form').hidden=true;$('#member-code-form').hidden=false;message('Enter the code from your email, or use another email.');}}}catch(e){showLogin();$('#email-submit').disabled=true;message(e.message,true);}
  }
  window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
  bootstrap();
})();
