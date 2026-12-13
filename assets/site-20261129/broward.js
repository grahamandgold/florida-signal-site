/* Read-only homepage map editions. The public Records feed remains independent.
 * All local snapshots are dated selections. No owner names, addresses for service
 * of process or email fields belong here. */
(() => {
  'use strict';
  const file = new URL('broward-sample.json', document.currentScript.src);
  file.search = document.currentScript.src.split('?')[1] || '';
  const fmt = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',maximumFractionDigits:0});
  const date = s => new Date(s+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  const node = (tag,text,cls) => {
    const n=document.createElement(tag);
    if (text != null) n.textContent=text;
    if (cls) n.className=cls;
    return n;
  };
  const link=(name,href)=>{
    const a=node('a',name+' ↗');
    a.href=href; a.target='_blank'; a.rel='noopener noreferrer';return a;
  };
  const sources={
    county:'https://officialrecords.broward.org/AcclaimWeb/',
    faa:'https://oeaaa.faa.gov/oeaaa/oe3a/main/#/search/records',
    city:'https://aca-prod.accela.com/FTL/Default.aspx'
  };
  const labels={sales:'Deed',planning:'Planning request',faa:'FAA filing',permits:'Permit record',early:'Seen early'};
  function caption({kind,r}){
    if(kind==='early')return 'Holy Cross · 14 months from request to permit application';
    if(kind==='sales')return fmt.format(r[6])+' deed · '+r[4];
    if(kind==='planning')return (r[7]?r[7]+' units proposed · ':'')+r[4];
    if(kind==='faa')return (r[8]?r[8]+' · ':'')+r[5]+(r[6] ? ' · '+r[6]+' ft above ground':'')+' · '+(r[4]||'Broward');
    return r[5]+' · '+r[4];
  }
  function report(record) {
    const {kind,r}=record, box=node('article',null,'fs-file');
    const facts=node('dl'), links=node('div',null,'fs-receipts');
    const fact=(k,v)=>{if(v)facts.append(node('dt',k),node('dd',String(v)))};
    const parcel=()=>links.append(link('Property card','https://bcpa.net/RecInfo.asp?URL_Folio='+encodeURIComponent(r[5])));
    box.append(node('p',labels[kind]+(kind==='sales'?' recorded · ':' · ')+date(r[1]),'fs-kicker'),node('h3',caption(record)),node('code',r[0]));
    let caveat='';
    if(kind==='planning'){
      fact('Building area',r[8]?Number(r[8].replace(/,/g,'')).toLocaleString('en-US')+' sq ft':'');
      fact('Height as filed',r[9]);fact('Folio',r[5]);links.append(link('City request',r[6]));parcel();
      caveat='Proposal only. The dot marks a parcel center. The height field does not specify a unit.';
    } else if(kind==='sales'){
      if(r[7]){
        if(r[0]==='121188942')fact('Sale date','Oct. 30, 2026');
        if(r[0]==='120934668')fact('Sale date','June 10, 2026');
        fact('Company buyer',r[9]);fact('Linked mortgage',fmt.format(r[8])+' · '+r[7]);
        fact('Mortgage ÷ price',Math.round(r[8]/r[6]*100)+'%');
        const match=record.request;
        if(match){fact('Later request',date(match[1])+' · '+match[0]);links.append(link('City request',match[6]));}
        links.append(link('Company search','https://search.sunbiz.org/Inquiry/CorporationSearch/SearchResults?inquiryType=EntityName&searchTerm='+encodeURIComponent(r[9])));
      }
      fact('Folio',r[5]);parcel();links.append(link('Search county records',sources.county));
      caveat='See the property card for sales history. A deed amount is not an appraisal. '+(r[0]==='121159895'?'Plantation permits are outside our coverage.':'Permit coverage is limited to Fort Lauderdale.');
    } else if(kind==='early'){
      fact('Site plan','Apr. 22, 2025');fact('Application','Apr. 9, 2026');fact('City contract value','$11.8 million');
      ['UDP-PDMR-25040','UDP-S25014','PXA2-BLD-26040005'].forEach((id,i)=>links.append(link(id,r[5+i])));
      caveat='One documented project. Applying for a permit does not establish approval.';
    } else if(kind==='faa'){
      fact('Nearest city',r[4]);fact('Sponsor',r[7]);fact('Structure',r[5]);
      fact('Filed location',r[2].toFixed(5)+', '+r[3].toFixed(5));
      if (record.related?.length) fact('Also at this site',record.related.map(x=>x.r[5]+' · '+x.r[0]).join(' / '));
      links.append(link('Search FAA by case number',sources.faa));
      caveat='Location comes from FAA coordinates. An airspace filing does not establish local approval or construction.';
    } else {
      fact('Declared value',r[6]>0?fmt.format(r[6]):'');fact('Work',r[7]);links.append(link('Search LauderBuild by number',sources.city));
      caveat='An application does not establish approval or completion.';
    }
    box.append(facts,node('p',caveat),links);return box;
  }
  const views=[
    ['planning','Planning requests','Fort Lauderdale · 8 of 15 mapped. Seven await location review. Dots mark parcel centers.'],
    ['sales','Sales & mortgages','Broward deeds over $100 matched to one parcel. Two include linked mortgages.'],
    ['permits','Permits · Fort Lauderdale','Fort Lauderdale only. Selected from 700 recent applications, excluding revisions and other administrative filings.'],
    ['faa','FAA filings','Broward cranes, towers and buildings from 200 recent FAA records, checked against the county line.'],
    ['skyline','The Next Skyline','Diamonds show 104 Broward FAA cases. Circles show four city proposals with heights. One site may have several filings.'],
    ['money','Follow the Money','Two company purchases linked by parcel to a mortgage and a later planning request. Dates span deed recording to request.'],
    ['early','Seen Early','Holy Cross emergency department · 435 days from planning request to permit application.']
  ];
  function group(data){
    const sets={};
    for(const kind of Object.keys(labels))sets[kind]=data[kind].map(r=>({kind,r}));
    for(const sale of sets.sales)if(sale.r[10])sale.request=data.planning.find(p=>p[0]===sale.r[10]&&p[5]===sale.r[5]&&p[1]>sale.r[1]);
    // Same-site groups were checked against names on the FAA filings.
    // Do not merge nearby structures or turn a case count into a project count.
    const groups=new Map();
    for (const entry of sets.faa) {
      const site=entry.r[8];
      if (!site) continue;
      if (!groups.has(site)) groups.set(site,[]);
      groups.get(site).push(entry);
    }
    for (const entries of groups.values()) for (const item of entries) item.related=entries.filter(other=>other!==item);
    sets.faa=sets.faa.flatMap(item=>!item.r[8]?[item]:groups.get(item.r[8])[0]===item?groups.get(item.r[8]):[]);
    return {...sets,skyline:[...sets.faa,...sets.planning.filter(({r})=>r[9])],money:sets.sales.filter(d=>d.request)};
  }
  function period(items,id){
    const dates=items.map(x=>x.r[1]);
    if(id==='money')for(const x of items) dates.push(x.request[1]);
    if(id==='early') dates.push('2026-04-09');
    dates.sort();
    return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
      .formatRange(new Date(dates[0]+'T12:00Z'),new Date(dates.at(-1)+'T12:00Z'));
  }
  window.attachBrowardViews=async(atlas,map,doc,redraw)=>{
    const L=doc.defaultView.L, pick=atlas.querySelector('#fs-edition'), controls=pick.parentElement;
    const list=atlas.querySelector('#fs-findings'), toggle=atlas.querySelector('#fs-list'), scope=atlas.querySelector('#fs-scope');
    const frame=atlas.querySelector('iframe'), modes=atlas.querySelector('.fs-modes');
    frame.addEventListener('fs-resize',()=>requestAnimationFrame(()=>map.invalidateSize({animate:false,pan:true})));
    let sets;
    try{
      const response=await fetch(file,{credentials:'omit'});
      if(!response.ok)throw Error('Missing snapshot');
      sets=group(await response.json());
    }catch(e){scope.hidden=false;scope.textContent='Dated samples unavailable. Live Records is separate.';return;}
    const storyIds=new Set(['skyline','money','early']);
    for (const [label,story] of [['Dated samples',false],['Dated stories',true]]){
      const section=node('optgroup');
      section.label=label;
      for(const [id,title] of views){
        if(storyIds.has(id)===story && sets[id].length) section.append(new Option(title,id));
      }
      if (section.childElementCount) pick.append(section);
    }
    controls.hidden=false;
    const pane=map.createPane('editions');pane.style.zIndex='570';
    let collection=null,items=[],index=0,sourceFocus,liveView,selected;
    const resize=new ResizeObserver(()=>map.invalidateSize({animate:false,pan:true,debounceMoveend:true}));
    // An iframe can change height a frame before its inner map does. Measure
    // Leaflet's own container, then fit against its settled dimensions.
    resize.observe(map.getContainer());
    let viewChange=0;
    function afterResize(apply){
      const change=++viewChange;
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(change!==viewChange || !frame.isConnected || !list.hidden) return;
        map.invalidateSize({animate:false});
        apply();
        redraw();
      }));
    }
    function position(item){
      if(selected)selected.classList.remove('fs-selected');
      selected=item.marker.getElement();
      selected.classList.add('fs-selected');
      item.marker.setZIndexOffset(1000);
      map.invalidateSize({animate:false});
      map.setView(item.r.slice(2,4),Math.max(15,map.getZoom()),{animate:false});
    }
    const close=()=>{selected?.classList.remove('fs-selected');selected=null;list.hidden=true;list.replaceChildren();toggle.textContent='View list';toggle.setAttribute('aria-expanded','false');};
    function show(item){
      sourceFocus=doc.activeElement?.classList?.contains('fs-edition-point')?doc.activeElement:pick;
      const box=report(item),quit=node('button','Close'),back=node('button','All results');
      quit.type=back.type='button';
      quit.onclick=()=>{close();(sourceFocus.isConnected?sourceFocus:pick).focus({preventScroll:true});};
      back.onclick=()=>showList();
      if(item.related?.length) {
        const same=node('div',null,'fs-same-site');
        for(const other of item.related) {
          const button=node('button','View '+other.r[5].toLowerCase()+' · '+other.r[0]);
          button.type='button';button.onclick=()=>show(other);same.append(button);
        }
        box.append(same);
      }
      list.replaceChildren(quit,back,box);list.scrollTop=0;list.hidden=false;
      toggle.setAttribute('aria-expanded','true');toggle.textContent='Hide details';
      position(item);
      // Let both documents finish reflow when the mobile detail sheet opens.
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(!box.isConnected || list.hidden) return;
        map.invalidateSize({animate:false});
        map.panTo(item.r.slice(2,4),{animate:false});
      }));
      quit.focus({preventScroll:true});
      list.scrollIntoView({block:'nearest',behavior:'instant'});
    }
    function showList(){
      if(selected)selected.classList.remove('fs-selected');
      const results=node('ol'),next=node('button','More records'),quit=node('button','Close list');
      const chunk=()=>{
        for(const item of items.slice(index,index+12)){
          const line=node('li'),btn=node('button',caption(item));
          btn.type='button';btn.onclick=()=>show(item);line.append(btn,node('span',date(item.r[1])));results.append(line);
        }
        index+=12;next.hidden=index>=items.length;
      };
      index=0;chunk();next.type=quit.type='button';
      next.onclick=()=>{const start=index;chunk();results.children[start]?.querySelector('button').focus();};
      quit.onclick=()=>{close();toggle.focus()};
      list.replaceChildren(quit,results,next);list.scrollTop=0;list.hidden=false;toggle.setAttribute('aria-expanded','true');toggle.textContent='Hide list';
      quit.focus({preventScroll:true});list.scrollIntoView({block:'nearest',behavior:'instant'});
    }
    function render(fit=true){
      close();
      if(collection){collection.remove();collection=null;}
      const id=pick.value, active=id!=='live';
      if (active && !liveView) liveView={center:map.getCenter(),zoom:map.getZoom()};
      map.closePopup();
      scope.hidden=toggle.hidden=!active;
      modes.querySelector('[data-mode=all]').hidden=active;
      modes.querySelector('[data-mode=records]').textContent=active?'← Back to live records':'Records';
      atlas.querySelector('.fs-coverage').open=false;
      atlas.classList.toggle('fs-dated',active);
      atlas.querySelector('.fs-atlas-head .fs-kicker').textContent=active?'Dated selection · Dec. 13, 2026':'Public records · Live map';
      doc.documentElement.classList.toggle('fs-dated',active);
      modes.querySelector('[data-mode=records]').setAttribute('aria-pressed',String(!active));
      if(!active){
        frame.title='Florida Signal live public record map';
        if(liveView){
          map.options.zoomSnap=liveView.snap;
          const previous=liveView;
          liveView=null;
          map.invalidateSize({animate:false});
          map.setView(previous.center,previous.zoom,{animate:false});
          afterResize(()=>{
            map.setView(previous.center,previous.zoom,{animate:false});
            doc.dispatchEvent(new doc.defaultView.Event('fs-resume-records'));
          });
        }
        redraw();return;
      }
      const [,name,description]=views.find(v=>v[0]===id);
      items=sets[id];
      frame.title=name+' · dated selection';toggle.disabled=!items.length;
      const units={planning:'requests',sales:'deeds',permits:'filings',faa:'FAA cases',skyline:'filings',money:'purchases',early:'project'};
      const badge=node('strong',(storyIds.has(id)?'Dated story':'Dated sample')+' · '+items.length+' '+units[id]);
      scope.replaceChildren(badge,node('span',period(items,id),'fs-range'),node('span',description,'fs-criteria'));
      collection=L.layerGroup().addTo(map);
      const bounds=L.latLngBounds([]);
      for(const item of items){
        const ll=item.r.slice(2,4);
        const icon=L.divIcon({className:'fs-edition-point fs-'+item.kind,iconSize:[30,30],html:'<span></span>'});
        const m=L.marker(ll,{icon,pane:'editions',title:caption(item),keyboard:true,autoPanOnFocus:false}).addTo(collection);
        item.marker=m;
        m.getElement().setAttribute('aria-label',caption(item));
        // The adjacent list exposes every record without hundreds of tab stops.
        m.getElement().tabIndex=-1;
        m.on('click',()=>show(item));bounds.extend(ll);
      }
      map.invalidateSize({animate:false});
      if(fit&&bounds.isValid()) {
        // Fit the actual eastern sites. Whole zoom steps can otherwise leave nearly
        // half the screen empty on wide displays, so allow quarter steps here.
        if (!Object.hasOwn(liveView,'snap')) liveView.snap=map.options.zoomSnap;
        map.options.zoomSnap=0.25;
        const fitSites=()=>map.fitBounds(bounds,{padding:[25,25],maxZoom:15,animate:false});
        fitSites();
        afterResize(fitSites);
      }
      redraw();
    }
    pick.onchange=()=>{
      const chosen=pick.value;
      if(modes.querySelector('[data-mode=all]').getAttribute('aria-pressed')==='true'){
        pick.value='live';
        modes.querySelector('[data-mode=records]').click();
        pick.value=chosen;
      }
      render();
    };
    toggle.onclick=()=>list.hidden?showList():close();
    list.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();close();pick.focus();}};
    modes.addEventListener('click',e=>{if(e.target.closest('button')&&pick.value!=='live'){pick.value='live';render(false);}},true);
    map.on('unload',()=>{viewChange++;resize.disconnect();if(collection)collection.remove();});
  };
})();
