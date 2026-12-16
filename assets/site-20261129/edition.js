(() => {
  // An unlisted reader, not an authorization check. Only Home links change
  // in tabs that have visited the preview. Opening / always shows the cover.
  if (document.body.hasAttribute('data-cover-active')) {
    let inPreview = document.body.hasAttribute('data-reader-preview');
    try {
      if (inPreview) sessionStorage.setItem('fs-reader-preview','yes');
      else inPreview = sessionStorage.getItem('fs-reader-preview') === 'yes';
    } catch { /* Storage can be disabled. The direct address still works. */ }
    if (inPreview) {
      for (const link of document.querySelectorAll('a[href="/"]')) link.href='/preview/';
    }
  }
  const menu = document.querySelector('#ed-menu');
  const toggle = document.querySelector('.ed-open');
  toggle.addEventListener('click', () => {
    menu.showModal();
    toggle.setAttribute('aria-expanded','true');
    menu.querySelector('.ed-close').focus();
  });
  menu.addEventListener('close', () => toggle.setAttribute('aria-expanded','false'));
  menu.addEventListener('click', e => {
    if (e.target.closest('a, .ed-close')) menu.close();
  }, true);
  for (const el of document.querySelectorAll('.ed-visual img')) {
    const failed = () => {
      const lead=el.closest('.ed-lead');
      if (lead) lead.dataset.image='text';
      el.parentElement.classList.add('ed-fallback');
      el.alt='';
      const fig = el.closest('figure')?.querySelector('figcaption');
      if(fig) fig.hidden=true;
    };
    el.addEventListener('error',failed);
    if(el.complete && !el.naturalWidth) failed();
  }
  const place = document.getElementById('ed-location');
  if (place) {
    const bar = place.closest('.ed-places');
    const status = bar.querySelector('[role=status]');
    const cards = Array.from(document.querySelectorAll('main .story-list article'));
    function showPlace() {
      const key = new URL(location.href).searchParams.get('place') || '';
      place.value = [...place.options].some(option => option.value === key) ? key : '';
      let total = 0;
      for (const card of cards) {
        const field = place.value.includes('/') ? card.dataset.places : card.dataset.market;
        card.hidden = !!place.value && !(field || '').split(' ').includes(place.value);
        if (!card.hidden) total++;
      }
      status.textContent = total === 1 ? '1 story' : total + ' stories';
      bar.hidden = false;
    }
    place.addEventListener('change', () => {
      const url = new URL(location.href);
      if (place.value) url.searchParams.set('place', place.value);
      else url.searchParams.delete('place');
      history.pushState(null, '', url);
      showPlace();
    });
    window.addEventListener('popstate', showPlace);
    showPlace();
  }
  const track = document.querySelector('#ed-scroll');
  if(!track) return;
  const action = document.querySelector('.ed-next');
  const reduced = matchMedia('(prefers-reduced-motion:reduce)');
  function display(){
    const end = track.scrollLeft+track.clientWidth >= track.scrollWidth-2;
    action.toggleAttribute('data-end',end);
    action.setAttribute('aria-label',end?'Back to first map sample':'Next map sample');
  }
  function size(){
    action.hidden = track.scrollWidth <= track.parentElement.clientWidth + 1;
    action.toggleAttribute('data-needs-scroll',!action.hidden);
    display();
  }
  track.addEventListener('scroll',display,{passive:true});
  new ResizeObserver(size).observe(track.parentElement);
  document.fonts.ready.then(size);
  action.addEventListener('click',()=>{
    const next = [...track.children].find(item => item.getBoundingClientRect().left > track.getBoundingClientRect().left+6);
    const x = action.hasAttribute('data-end') || !next ? 0 : next.offsetLeft-track.offsetLeft;
    track.scrollTo({left:x,behavior:reduced.matches?'instant':'smooth'});
  });
  track.addEventListener('keydown', event=>{
    const dir=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;
    if(!dir)return;
    event.preventDefault();
    const links = [...track.children];
    links[(links.indexOf(event.target)+dir+links.length)%links.length].focus();
  });
  // A reader can tap the strip before the lazy frame has finished loading.
  let queued;
  const select = document.querySelector('#fs-edition');
  function apply(){
    if(!queued || !select.onchange || ![...select.options].some(o=>o.value===queued))return;
    select.value=queued;
    queued=null;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  }
  new MutationObserver(apply).observe(select,{childList:true,subtree:true});
  document.addEventListener('click',event=>{
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button)return;
    const a=event.target.closest('a,button');
    if(a?.matches('[data-sample]')) {queued=a.dataset.sample;requestAnimationFrame(apply);}
    else if(a?.matches('[data-mode],#fs-expand-map,[href="#broward-map"],.bottom-nav a[href="/map/"]')) queued=null;
  },true);
})();

(() => {
  const toggle=document.querySelector('[data-record-lines]');
  const frame=document.querySelector('#live-map');
  if(!toggle || !frame)return;
  function connect(){
    const source=frame.contentDocument?.querySelector('[data-lines]');
    toggle.disabled=!source;
    if(!source)return;
    toggle.checked=source.checked;
    toggle.onchange=()=>{if(toggle.checked!==source.checked)source.click()};
    source.addEventListener('change',()=>{toggle.checked=source.checked});
  }
  frame.addEventListener('load',connect);
  connect();
})();
