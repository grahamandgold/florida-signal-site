(() => {
  const atlas = document.querySelector('.fs-atlas');
  const frame = atlas.querySelector('iframe');
  const expand = atlas.querySelector('#fs-expand-map');
  const hint = atlas.querySelector('.fs-record-help');
  const defaultHint = hint.textContent;
  const region=atlas.parentElement;
  const mobile=matchMedia('(max-width: 740px)');
  const inactive=[];
  // Only active map geography is included by the signed edition builder.
  const towns = JSON.parse(atlas.querySelector('#fs-town').dataset.anchors);
  function labelTowns(map, doc) {
    const box = map.getContainer();
    const source=doc.querySelector('[data-lines]');
    const toggle=atlas.querySelector('[data-frame-lines]');
    if(source && toggle){
      toggle.disabled=false;
      toggle.checked=source.checked;
      toggle.onchange=()=>{if(toggle.checked!==source.checked)source.click()};
    }
    const chooser = atlas.querySelector('#fs-town');
    // Keep controls off the data. Preserve the native controls until the toolbar is ready.
    const bar=atlas.querySelector('.ed-map-tools');
    const [less,more,key,reset]=bar.querySelectorAll('button');
    key.onclick=()=>{
      key.setAttribute('aria-expanded',String(atlas.classList.toggle('ed-open-key')));
      if(atlas.classList.contains('ed-open-key')) atlas.querySelector('.ed-key').scrollIntoView({block:'nearest'});
    };

    less.onclick=()=>map.zoomOut();
    more.onclick=()=>map.zoomIn();
    reset.onclick=()=>{chooser.value='';selected='';doc.querySelector('.map-reset-control')?.click();schedule()};
    function updateZoom(){
      less.disabled=map.getZoom()<=map.getMinZoom();
      more.disabled=map.getZoom()>=map.getMaxZoom();
    }
    map.on('zoomend',updateZoom);
    map.on('unload',()=>{bar.hidden=true;box.classList.remove('ed-toolbar')});
    updateZoom();bar.hidden=false;
    box.classList.add('ed-toolbar');
    chooser.length = 1;
    towns.forEach(([name],i) => chooser.add(new Option(name,String(i))));
    chooser.parentElement.hidden = false;
    const labels = doc.createElement('div');
    labels.className = 'fs-towns';
    labels.setAttribute('aria-hidden','true');
    box.append(labels);
    let selected = '';
    let scheduled = false;
    function draw() {
      scheduled = false;
      if (!box.isConnected) return;
      labels.replaceChildren();
      const {x:w,y:h} = map.getSize();
      const origin = box.getBoundingClientRect();
      // Leave space for controls, numbers and previously placed type.
      const occupied = [];
      const blocked = [];
      box.querySelectorAll('.marker-cluster div,.fs-record-marker span,.fs-active-pin,.fs-edition-point span,.leaflet-control,.map-key,.map-signal-control,.map-reset-control,.leaflet-popup').forEach(node => {
        const b = node.getBoundingClientRect();
        if (!b.width || b.right < origin.left || b.left > origin.right) return;
        if (node.closest('.leaflet-marker-icon')?.style.opacity==='0') return;
        const marker = node.matches('.marker-cluster div,.fs-record-marker span,.fs-active-pin,.fs-edition-point span');
        const inset = marker ? 2 : 0;
        (marker ? occupied : blocked).push([b.left-origin.left+inset,b.top-origin.top+inset,b.right-origin.left-inset,b.bottom-origin.top-inset]);
      });
      const priority = [selected,'Fort Lauderdale','Hollywood','Pompano Beach','Oakland Park','Wilton Manors','Plantation','Dania Beach','Lauderhill','Sunrise','Lauderdale Lakes','Davie'];
      const rank = name => priority.includes(name) ? priority.indexOf(name) : 100;
      const gaps = [];
      for (let dx=-48;dx<=48;dx+=6) {
        for (let dy=-48;dy<=48;dy+=4) gaps.push([dx,dy]);
      }
      gaps.sort(([a,b],[c,d])=>a*a+b*b-c*c-d*d);
      const intersects = ([a,b,c,d],[x,y,r,t]) => a<r && c>x && b<t && d>y;
      for (const [name,lat,lng] of [...towns].sort((a,b)=>rank(a[0])-rank(b[0]))) {
        const {x,y} = map.latLngToContainerPoint([lat,lng]);
        if (x<0 || x>w || y<0 || y>h || (map.getZoom()<11 && rank(name)>5)) continue;
        const el = doc.createElement('span');
        el.textContent = name;
        if (name===selected || name==='Fort Lauderdale') el.className = 'fs-town-main';
        labels.append(el);
        let best = null;
        for (const compact of [false,true]) {
          if (compact && !name.includes(' ')) continue;
          el.classList.toggle('fs-town-compact', compact);
          const width=el.offsetWidth, height=el.offsetHeight;
          for (const [dx,dy] of gaps) {
            if(name!==selected && name!=='Fort Lauderdale' && Math.abs(dy)>(rank(name)>10?16:35)) continue;
            const l=Math.round(x+dx-width/2), top=Math.round(y+dy-height/2);
            const bounds=[l,top,l+width,top+height];
            if (l<4 || top<5 || l+width>w-4 || top+height>h-5 || blocked.some(r=>intersects(r,bounds))) continue;
            if (!occupied.some(r=>intersects(r,bounds))) { best={l,top,bounds}; break; }
          }
          if (best) break;
        }
        if (!best) { el.remove(); continue; }
        el.style.left=best.l+'px';
        el.style.top=best.top+'px';
        const [a,b,c,d] = best.bounds;
        blocked.push([a-6,b-5,c+6,d+5]);
      }
    }
    function schedule() {
      if (!scheduled) { scheduled = true; requestAnimationFrame(draw); }
    }
    chooser.onchange = () => {
      const target=towns[chooser.value];
      if (!target) return;
      selected=target[0];
      map.setView([target[1],target[2]],13,{animate:false});
      schedule();
    };
    map.on('movestart',()=>labels.replaceChildren());
    map.on('moveend',()=>{
      const picked = towns[chooser.value];
      if (picked && !map.getBounds().contains([picked[1],picked[2]])) {
        selected = '';
        chooser.value = '';
      }
    });
    map.on('moveend resize zoomend layeradd layerremove popupopen popupclose',schedule);
    box.addEventListener('toggle',schedule,true);
    box.addEventListener('animationend',schedule);
    box.addEventListener('transitionend',schedule);
    doc.fonts?.ready.then(schedule);
    map.on('unload',()=>{ chooser.parentElement.hidden=true; chooser.onchange=null; });
    addHeatViews(map, doc, schedule);
    window.attachBrowardViews?.(atlas, map, doc, schedule);
    schedule();
  }
  // Presentation only. Reuse the public map's rendered application markers,
  // without additional API calls, storage, addresses, or a second record feed.
  function addHeatViews(map, doc, redraw) {
    const L = doc.defaultView.L;
    if (!L.heatLayer) return;
    const panel = atlas.querySelector('.fs-modes');
    const buttons = panel.querySelectorAll('button');
    const info = atlas.querySelector('.fs-heat-info');
    const context = info.querySelector('[role=status]');
    const explanation = info.querySelector('.fs-method');
    const heatButton = panel.querySelector('[data-mode="all"]');
    const points = new Map();
    let mode = 'records';
    let heat;
    let scheduled = false;
    function capture(marker) {
      const row = marker.record;
      if (!row?.permit_number || !marker.getLatLng || points.has(row.permit_number) || points.size>=700) return;
      points.set(row.permit_number, {
        location:marker.getLatLng(),
        date:String(row.applied_date || '').slice(0,10)
      });
      if (!scheduled) {
        scheduled = true;
        requestAnimationFrame(() => {
          scheduled = false;
          heatButton.disabled = points.size===0;
          if (mode!=='records') renderMode();
        });
      }
    }
    function describe() {
      if (mode==='records') return;
      const bounds=map.getBounds();
      const inView=[...points.values()].filter(p=>bounds.contains(p.location));
      const n=inView.length;
      const dates=inView.map(p=>p.date).filter(v=>/^\d{4}-\d{2}-\d{2}$/.test(v)).sort();
      const format = v => new Date(v+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
      const range=dates.length ? ' Filed '+format(dates[0])+(dates[0]===dates[dates.length-1]?'':' – '+format(dates[dates.length-1]))+'.' : '';
      context.textContent=n ? n+(n===1 ? ' mapped application' : ' mapped applications')+' in view.'+range :
        'No applications from this sample in view. Zoom out or choose another town.';
      explanation.textContent='Each mapped application counts once. Color varies with zoom. An application does not establish approval.';
    }
    function renderMode() {
      const active=mode==='all';
      if (heat) { heat.remove(); heat=null; }
      if (active) {
        const data=[...points.values()].map(p=>[p.location.lat,p.location.lng,1]);
        heat=L.heatLayer(data,{radius:14,blur:12,minOpacity:.14,maxZoom:16,
          gradient:{.22:'#5298fc',.41:'#36dfd5',.65:'#ffde68',.85:'#ff7e34',1:'#ce2353'}});
        heat.addTo(map);
      }
      frame.title=active ? 'Permit application density' : 'Florida Signal live public record map';
      map.closePopup();
      doc.documentElement.classList.toggle('fs-heat',active);
      buttons.forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.mode===mode)));
      info.hidden=!active;
      hint.hidden=active;
      atlas.classList.toggle('fs-show-heat',active);
      atlas.querySelector('.fs-coverage').open=false;
      describe();
      redraw();
    }
    buttons.forEach(btn=>btn.onclick=()=>{
      if (mode===btn.dataset.mode) return;
      mode=btn.dataset.mode;
      renderMode();
    });
    map.on('layeradd',e=>capture(e.layer));
    map.eachLayer(capture);
    map.on('moveend resize',describe);
    map.on('unload',()=>{points.clear();buttons.forEach(btn=>btn.onclick=null);});
  }
  // Add presentation to this instance alone. A cross-origin embed keeps its original appearance.
  function styleEmbed() {
    const doc = frame.contentDocument;
    if (!doc?.defaultView?.L?.Map || !doc?.querySelector('#full-map') || doc.getElementById('home-map-palette')) return;
    const skin = doc.createElement('link');
    skin.id = 'home-map-palette';
    skin.rel = 'stylesheet';
    skin.href = '/assets/site-20261129/home-map.css?v=20261213e';
    doc.documentElement.dataset.homeMap = document.body.dataset.design;
    doc.head.append(skin);
    const pins = doc.createElement('link');
    pins.rel='stylesheet';
    pins.href='/assets/site-20261129/symbols.css';
    doc.head.append(pins);
    doc.addEventListener('keydown', event=>{
      if(event.key==='Escape' && !doc.querySelector('.leaflet-popup') && region.hasAttribute('aria-modal')){
        sizeMap(false); expand.focus();
      }
    });
    // The embedded layout hides the full map sidebar. Show its source warning
    // in place of the normal Records hint, without issuing another request.
    const coverage=atlas.querySelector('.fs-coverage');
    const coverageBody=atlas.querySelector('#fs-coverage-body');
    doc.addEventListener('fs-coverage',({detail})=>{
      const summary=document.createElement('ul');
      for(const layer of detail) {
        const row=document.createElement('li');
        row.textContent=layer;
        summary.append(row);
      }
      const note=document.createElement('p');
      note.textContent='Eligible records loaded for this area over the past year, up to 600 per source. Planning requests appear in dated samples. Dates reflect filings, not when a source was last checked.';
      coverageBody.replaceChildren(summary,note);
      coverage.hidden=false;
    });
    const dates={"permits": "Dec 12, 2026", "deeds": "Dec 8, 2026", "faa": "Dec 7, 2026"};
    const label={permits:'Permits',deeds:'Deeds',easements:'Easements',faa:'FAA filings',fdep:'Environmental filings'};
    const time=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/New_York',timeZoneName:'short'});
    const updateHint=()=>{
      const missing=JSON.parse(doc.documentElement.dataset.unavailable||'{}');
      const messages=[];
      const heatFailed=doc.documentElement.hasAttribute('data-heat-failed');
      if(heatFailed && (!('permits' in missing)||missing.permits))messages.push('Permit heat unavailable. Dated permit sample through '+dates.permits+'.');
      for(const [key,last] of Object.entries(missing)){
        const name=key==='permits' && heatFailed && !last?'Permits and heat':label[key];
        const detail=last?'Last loaded '+time.format(last)+'.':dates[key]?'Dated sample through '+dates[key]+'.':'Last load unknown.';
        messages.push(name+' unavailable. '+detail);
      }
      if(!messages.length && !doc.documentElement.hasAttribute('data-unavailable') && doc.querySelector('[data-signal-controls] .signal-error'))messages.push('Map sources unavailable. Last load unknown.');
      const status=messages.join(' ') || defaultHint;
      if(hint.dataset.notice!==status){
        hint.dataset.notice=status;
        if(messages.length){
          hint.replaceChildren(...messages.map(message=>{
            const line=document.createElement('span');
            const name=document.createElement('b');
            const detail=document.createElement('span');
            const split=message.indexOf('. ');
            name.textContent=message.slice(0,split+1)+' ';
            detail.textContent=message.slice(split+2);
            line.append(name,detail);
            return line;
          }));
        }else hint.textContent=defaultHint;
      }
      hint.classList.toggle('fs-incomplete',messages.length>0);
    };
    doc.addEventListener('ed-source-status',updateHint);
    updateHint();
    // Render the same OpenStreetMap layer at high density on Retina displays.
    // No additional layer, prefetch, or change to record locations or zoom.
    const view = doc.defaultView;
    if (view.L?.Map) view.L.Map.addInitHook(function () {
      if (this.getContainer().id === 'full-map') this.whenReady(() => labelTowns(this, doc));
    });
    if (view.navigator.connection?.saveData || view.devicePixelRatio < 1.5) return;
    view.L?.TileLayer?.addInitHook(function () {
      const opt = this.options;
      if (opt.maxNativeZoom !== 19 || opt.tileSize !== 256 || opt.zoomOffset !== 0) return;
      opt.tileSize = 128;
      opt.zoomOffset = 1;
      opt.maxNativeZoom = 18;
    });
  }
  // A fast cached Records response can create the map before the frame's load event.
  frame.addEventListener('fs-map-ready', styleEmbed);
  frame.addEventListener('load', styleEmbed);
  styleEmbed();
  // Resize in place. The embedded map retains its zoom and selection.
  function sizeMap(large) {
    while(inactive.length) inactive.pop().inert=false;
    if(large && mobile.matches){
      for(let x=region; x!==document.body; x=x.parentElement) {
        for(const sibling of x.parentElement.children){
          if(sibling!==x && sibling instanceof HTMLElement && !sibling.inert && !['SCRIPT','STYLE','LINK'].includes(sibling.tagName)){
            inactive.push(sibling);
            sibling.inert=true;
          }
        }
      }
      region.setAttribute('role','dialog');
      region.setAttribute('aria-modal','true');
    }else{
      region.removeAttribute('role');
      region.removeAttribute('aria-modal');
    }
    atlas.classList.remove('ed-open-key');
    atlas.querySelector('.ed-show').setAttribute('aria-expanded','false');
    atlas.classList.toggle('is-expanded', large);
    expand.setAttribute('aria-expanded', String(large));
    expand.textContent = large ? 'Exit full map' : 'Expand map';
    atlas.scrollIntoView({block:'start',behavior:'instant'});
    frame.dispatchEvent(new Event('fs-resize'));
  }
  // Keep the same map instance and its source warnings on small screens.
  // The bottom navigation retains /map/ as a standalone link without JS.
  function showMap() {
    if (matchMedia('(max-width: 740px)').matches) sizeMap(true);
    atlas.parentElement.focus({preventScroll:true});
  }
  function followMap(event) {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== '#broward-map') location.hash = 'broward-map';
    else atlas.scrollIntoView({block:'start', behavior:'instant'});
    showMap();
  }
  document.querySelectorAll('a[href="#broward-map"]').forEach(link=>link.addEventListener('click',followMap));
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelector('.bottom-nav a[href="/map/"]')?.addEventListener('click',followMap);
    if (location.hash === '#broward-map') showMap();
  });
  mobile.addEventListener('change',()=>{if(atlas.classList.contains('is-expanded'))sizeMap(false);});
  window.addEventListener('hashchange',()=>{
    if(location.hash!=='#broward-map' && region.hasAttribute('aria-modal')) sizeMap(false);
  });
  expand.hidden = false;
  expand.addEventListener('click', () => sizeMap(!atlas.classList.contains('is-expanded')));
  region.addEventListener('keydown', event => {
    if (event.key === 'Escape' && atlas.classList.contains('is-expanded')) sizeMap(false);
  });
})();
