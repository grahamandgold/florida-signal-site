(function(){
  'use strict';
  const $=s=>document.querySelector(s);
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const fmt=n=>n.toLocaleString('en-US');
  const fields={
    s:['Home transfers','Victoria Park led in transfers. Poinsettia Heights had the higher rate.','Victoria Park','Single-family parcels with a verified deed of $100,000 or more','h'],
    paired:['Demo + new build','Nine addresses had demolition and new construction applications.','Victoria Park','Addresses with both applications in the same 90 days'],
    overlap:['Plans on vacant land','Where did plans overlap with land classified as vacant commercial?','Flagler Village','Parcels classified as vacant commercial in July with a preliminary planning request','plots'],
    build:['New construction','Where are new builds on the table?','Victoria Park','Addresses with new construction applications'],
    demo:['Demolition','Where are owners proposing demolition?','Victoria Park','Addresses with demolition applications'],
    alter:['Alterations','Where are buildings being reworked?','Central Beach Alliance','Addresses with alteration filings'],
    addition:['Additions','Where are additions on the drawing board?','Rio Vista','Addresses with addition applications'],
    pool:['Pools & spas','Where are owners planning pools, spas or fountains?','Victoria Park','Addresses with pool, spa or fountain filings'],
    dock:['Waterfront work','Two waterfront neighborhoods account for 17 addresses.','Coral Ridge','Addresses with dock, boatlift, seawall or piling filings'],
    window:['Windows & doors','Where are owners planning window or door work?','Poinsettia Heights','Addresses with window or door applications'],
    impact:['Impact mentions','224 applications mention impact. Where are they?','Poinsettia Heights','Addresses mentioning “impact” in window or door filings'],
    roof:['Re-roofing','Where are owners applying to replace roofs?','Lauderdale Manors','Addresses with re-roof applications'],
    shutter:['Shutters','Where do shutter applications appear?','Coral Ridge','Addresses with shutter applications'],
    generator:['Generators','Where are people applying for generators?','Rio Vista','Addresses with generator applications'],
    plans:['Early planning','Seven Flagler Village parcels drew early plans.','Flagler Village','Parcels linked to preliminary planning requests','plots'],
    vc:['Vacant commercial','Where is vacant commercial land concentrated?','Flagler Village','Parcels classified as vacant commercial','plots'],
    vr:['Vacant residential','Where are residential lots classified as vacant?','Victoria Park','Parcels classified as vacant residential','plots'],
    vi:['Vacant industrial','Where is vacant industrial land concentrated?','Edgewood','Parcels classified as vacant industrial','plots']
  };
  const menu=$('#ra-layer'),chooser=$('#ra-hood'),map=$('#ra-map');
  const byName=(a,b)=>a.name.localeCompare(b.name);
  const colors=['#25465c','#285777','#1b7896','#1eabae','#62e5cf'];
  let data=[],active,mode='s',share=false;
  // Each view opens an editorial comparison. Its bars use the same rows as the map.
  const profiles={
    all:{layer:'s',place:'Victoria Park'},
    agents:{
      layer:'s',place:'Poinsettia Heights',share:true,
      title:'A higher share of homes changed hands in Poinsettia Heights than in Victoria Park.',
      chart:'Share of single-family parcels transferred',
      note:'Sept. 14 – Dec. 8 · Verified deeds of $100,000 or more. A transfer can involve more than one home.',
      series:r=>['Victoria Park','Poinsettia Heights',r.name].filter((name,i,a)=>a.indexOf(name)===i).map(name=>{
        const area=data.find(d=>d.name===name);
        return [name,area.h>=100?100*area.s/area.h:null,'s',name,true];
      })
    },
    developers:{
      layer:'paired',place:'Victoria Park',
      title:'In Victoria Park, one new build application preceded a demolition filing by 55 days.',
      chart:'Where the filings overlap',
      note:'Sept. 14 – Dec. 12 · Check the order of the filings. The work at a shared address could be unrelated.',
      series:r=>[['New construction',r.build,'build'],['Demolition',r.demo,'demo'],['Both filings',r.paired,'paired']]
    },
    brokers:{
      layer:'overlap',place:'Flagler Village',
      title:'Two of Flagler Village’s 77 vacant commercial parcels drew plans.',
      chart:'Which vacant parcels drew plans?',
      note:'July 19 land classifications and June 16 – Dec. 12 planning requests. Check the parcel before assuming it’s available.',
      series:r=>[['Vacant commercial',r.vc,'vc'],['Any parcel with plans',r.plans,'plans'],['In both groups',r.overlap,'overlap']]
    },
    contractors:{
      layer:'alter',place:'Galt Mile',
      title:'On Galt Mile, alterations outpaced window and door work.',
      chart:'Addresses by type of work',
      note:'Sept. 14 – Dec. 12 · An address can have several types of work. A filing doesn’t mean a job is open for bids.',
      series:r=>[['Alterations',r.alter,'alter'],['Windows & doors',r.window,'window'],['Re-roofing',r.roof,'roof']]
    },
    design:{
      layer:'dock',place:'Coral Ridge',
      title:'Waterfront work drew filings at nine Coral Ridge addresses and eight in Rio Vista.',
      chart:'Addresses with waterfront filings',
      note:'Sept. 14 – Dec. 12 · These applications include docks, boatlifts, seawalls and pilings. Check the scope at each site.',
      series:r=>['Coral Ridge','Rio Vista',r.name].filter((name,i,a)=>a.indexOf(name)===i).map(name=>[name,data.find(d=>d.name===name).dock,'dock',name])
    },
    'land-use':{
      layer:'plans',place:'Flagler Village',
      title:'Seven parcels in Flagler Village drew early planning requests.',
      chart:'Parcels with early plans',
      note:'June 16 – Dec. 12 · One request may span several parcels. Check the hearing agenda for the next public action.',
      series:r=>['Flagler Village','Edgewood','Downtown Fort Lauderdale',r.name].filter((name,i,a)=>a.indexOf(name)===i).map(name=>[name,data.find(d=>d.name===name).plans,'plans',name])
    }
  };
  const views=$('#ra-view'),copy=$('#ra-copy');
  let role='all';
  function drawComparison(){
    const profile=profiles[role], box=$('#ra-compare');
    $('#ra-top-five').hidden=!!profile.series;
    box.hidden=!profile.series;
    if(!profile.series)return;
    const items=profile.series(active);
    const max=Math.max(1,...items.map(x=>x[1]||0));
    const unit=role==='agents'?'100+ homes':role==='design'||role==='land-use'?'By area':active.name;
    const related=role==='developers'?'<a href="#ra-sequence">Compare the two filing timelines ↓</a>':role==='land-use'?'<a href="/fort-lauderdale/meetings/">See agendas →</a>':'';
    const buttons=items.map(([label,value,key,place=active.name,isPercent])=>{
      const amount=value===null?'—':isPercent?value.toFixed(2)+'%':fmt(value);
      return `<button type="button" data-area="${esc(place)}" data-layer="${key}" aria-pressed="${mode===key&&place===active.name}"><span>${esc(label)}</span><i aria-hidden="true" style="--extent:${(value||0)*100/max}%"></i><b>${amount}</b></button>`;
    });
    box.innerHTML=`<div class="ra-caption"><span>${esc(profile.chart)}</span><span>${esc(unit)}</span></div>${buttons.join('')}<p class="ra-context">${esc(profile.note)} ${related}</p>`;
  }
  function updateLink(){
    const url=new URL('/research/',location.origin);
    url.searchParams.set('view',role);
    url.searchParams.set('layer',mode);
    url.searchParams.set('area',active.name);
    if(share)url.searchParams.set('measure','share');
    if(!$('#ra-lines').checked)url.searchParams.set('lines','off');
    copy.href=url.href;
    copy.textContent='Copy view link';
  }
  function selectView(name,params){
    role=Object.hasOwn(profiles,name)?name:'all';
    const profile=profiles[role];
    const layer=params?.get('layer');
    mode=Object.hasOwn(fields,layer)?layer:profile.layer;
    share=layer?params.get('measure')==='share':!!profile.share;
    views.value=role;
    for(const el of $('#ra-professions').children)el.setAttribute('aria-pressed',String(el.value===role));
    const place=params?.get('area');
    pick(data.some(r=>r.name===place)?place:profile.place);
  }
  function startViews(){
    for(const {value,text} of views.options){
      const button=document.createElement('button');
      button.type='button';button.value=value;button.textContent=text;
      button.onclick=()=>selectView(value);
      $('#ra-professions').append(button);
    }
    views.onchange=()=>selectView(views.value);
    copy.onclick=async e=>{
      if(!navigator.clipboard?.writeText)return;
      e.preventDefault();
      const url=copy.href;
      try{
        await navigator.clipboard.writeText(url);
        if(copy.href===url)copy.textContent='Link copied';
      }catch{location.assign(url)}
    };
    const params=new URLSearchParams(location.search);
    $('.ra-views').hidden=false;
    if(params.get('lines')==='off')$('#ra-lines').checked=false;
    map.classList.toggle('no-lines',!$('#ra-lines').checked);
    selectView(params.get('view'),params);
  }
  function render(){
    const [,heading,,what,den='work']=fields[mode];
    const threshold=den==='work'?10:100;
    const score=r=>!share?r[mode]:r[den]>=threshold?r[mode]*100/r[den]:null;
    const display=v=>v===null?'—':share?v.toFixed(2)+'%':fmt(v);
    const basis=den==='h'?'single-family parcels':den==='plots'?'July parcels':'addresses with any selected filing';
    const sorted=data.slice().sort((a,b)=>(score(b)??-1)-(score(a)??-1)||byName(a,b));
    const top=score(sorted[0])||1;
    const positive=sorted.filter(r=>score(r)>0);
    const p=profiles[role];
    $('#ra-question').textContent=p.title&&mode===p.layer?p.title:heading;
    $('#ra-dates').textContent=mode==='s'?'Sept. 14 – Dec. 8, 2026':['plans','overlap'].includes(mode)?'June 16 – Dec. 12, 2026':den==='plots'?'July 19, 2026':'Sept. 14 – Dec. 12, 2026';
    $('#ra-unit').textContent=what+'.'+(share?` Share of ${basis}. Minimum base of ${threshold}.`:'');
    $('#ra-col').textContent=share?'Share':den==='work'?'Addresses':'Parcels';
    menu.value=mode;chooser.value=active.name;
    $('#ra-volume').setAttribute('aria-pressed',String(!share));
    $('#ra-share').setAttribute('aria-pressed',String(share));
    for(const r of data){
      const n=score(r);
      r.el.setAttribute('fill',n===null?'url(#ra-hatch)':colors[n===0?0:Math.ceil(n/top*4)]);
      r.el.setAttribute('class',r===active?'ra-selected':'');
      r.el.firstChild.textContent=r.name+' · '+display(n);
    }
    $('.ra-polys').append(active.el);
    const highlights=mode==='s'?['Victoria Park','Poinsettia Heights']:mode==='dock'?['Coral Ridge','Rio Vista']:[];
    const annotated=[],labels=$('.ra-annotations');
    labels.replaceChildren();
    const scale=map.clientWidth<450?1.72:1;
    for(const r of [active,...highlights.map(name=>data.find(r=>r.name===name)),...positive]){
      if(!r||annotated.includes(r)||annotated.length>=4)continue;
      const y=r.y,left=r.x<3660;
      const tag=r.name+'  '+display(score(r));
      const w=Math.min(1650,(tag.length*20+54)*scale);
      if(annotated.length&&(annotated.some(o=>Math.abs(o.y-y)<104*scale)||w>1020))continue;
      // Keep the dot exposed even on phones and for long association names.
      const onLeft=left ? r.x-w>2740 || r.x+w>4440 : r.x+w>4440 && r.x-w>2740;
      const x=onLeft?Math.max(2690,r.x-w-65):Math.min(4510-w,r.x+65);
      const color=r===active?'#ffd185':'#f4fcff';
      labels.insertAdjacentHTML('beforeend',`<g transform="translate(0 ${y})"><line x1="${r.x}" x2="${onLeft?x+w:x}" stroke="${color}" stroke-width="5"/><circle cx="${r.x}" r="12" fill="${color}" stroke="#071827" stroke-width="5"/><rect x="${x}" y="${-34*scale}" rx="12" width="${w}" height="${68*scale}" fill="#071827" stroke="${r===active?color:'#537387'}" stroke-width="3"/><text x="${x+w/2}" y="${13*scale}" text-anchor="middle" font-size="${Math.min(38*scale, (w-28)*1.8/tag.length)}" fill="${color}">${esc(tag)}</text></g>`);
      annotated.push(r);
    }
    $('#ra-key').innerHTML=`<span>0</span>${colors.map(c=>`<i style="background:${c}"></i>`).join('')}<span>${display(top)}</span>${share?'<span>▧ Small base</span>':''}`;
    const row=r=>`<button type="button" data-area="${esc(r.name)}" aria-pressed="${r===active}"><span>${esc(r.name)}</span><i aria-hidden="true" style="--extent:${100*(score(r)??0)/top}%"></i><b>${display(score(r))}</b></button>`;
    $('#ra-ranking').innerHTML=positive.slice(0,5).map(row).join('');
    $('#ra-rows').innerHTML=sorted.map(row).join('');
    const extra=mode==='s'&&highlights.includes(active.name)?'Victoria Park had 34 of 1,832 (1.86%). Poinsettia Heights had 28 of 1,093 (2.56%).':
      mode==='dock'&&highlights.includes(active.name)?'Coral Ridge had nine addresses and Rio Vista had eight. Citywide, 62 addresses had filings.':
      `${active.name} · ${fmt(active[mode])} ${den==='work'?(active[mode]===1?'address':'addresses'):(active[mode]===1?'parcel':'parcels')}. ${share?`Base of ${fmt(active[den])} ${basis}.`:(mode==='plans'?`${active.overlap} also classified as vacant commercial in July.`:'')}`;
    $('#ra-reading').textContent=extra;
    drawComparison();
    updateLink();
    map.querySelector('svg').setAttribute('aria-label',heading+' '+extra+' Use the neighborhood selector or ranked list to explore.');
  }
  function pick(name,focus=false){
    active=data.find(x=>x.name===name)||data.slice().sort((a,b)=>b[mode]-a[mode])[0];
    render();
    if(focus)$('#neighborhoods').scrollIntoView({block:'start'});
  }
  function init(rows){
    if(rows.length!==86)throw Error('Incomplete areas');
    data=rows;
    menu.innerHTML=Object.keys(fields).map(key=>`<option value="${key}">${esc(fields[key][0])}</option>`).join('');
    chooser.innerHTML=rows.slice().sort(byName).map(r=>`<option>${esc(r.name)}</option>`).join('');
    map.innerHTML=`<svg role="img" xmlns="http://www.w3.org/2000/svg" viewBox="2660 1400 1890 1710">
      <defs><pattern id="ra-hatch" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#183c50"/><path d="M0 16L16 0" stroke="#547083" stroke-width="4"/></pattern></defs>
      <image href="/assets/site-20261129/broward.svg" width="5200" height="4901" preserveAspectRatio="none"/>
      <g class="ra-polys"></g>
      <g fill="#c7deec" font-size="41" text-anchor="middle" pointer-events="none">
        <text x="3230" y="1880">Oakland Park</text><text x="3460" y="2170">Wilton Manors</text><text x="2860" y="2420">Plantation</text>
        <text x="2900" y="1640">Lauderdale Lakes</text><text x="3520" y="1500">Pompano Beach</text>
        <text x="4310" y="2260" transform="rotate(-78 4310 2260)" fill="#8cb5c9" font-style="italic" letter-spacing="4">Atlantic Ocean</text>
      </g>
      <g transform="translate(4410 1590)" fill="#e8faff"><path d="M0 -65L-26 16L0 0L26 16Z"/><text y="65" font-size="42" text-anchor="middle">N</text></g>
      <g transform="translate(2760 3010)" fill="#fff"><path d="M0 -18V0H161V-18" stroke="white" stroke-width="6" fill="none"/><text x="80" y="-32" text-anchor="middle" font-size="39">1 mile</text></g>
      <g class="ra-annotations" pointer-events="none"></g></svg>`;
    for(const r of rows){
      const el=document.createElementNS('http://www.w3.org/2000/svg','path');
      el.setAttribute('d',r.path);el.setAttribute('fill-rule','evenodd');
      el.append(document.createElementNS(el.namespaceURI,'title'));
      el.addEventListener('click',()=>pick(r.name));
      $('.ra-polys').append(el);
      r.el=el;
    }
    chooser.onchange=()=>pick(chooser.value);
    menu.onchange=()=>{mode=menu.value;pick(role==='all'?fields[mode][2]:active.name)};
    $('#ra-share').onclick=()=>{share=true;render()};
    $('#ra-volume').onclick=()=>{share=false;render()};
    $('.ra').addEventListener('click', e=>{
      const b=e.target.closest('[data-area],[data-pick]');
      if(!b)return;
      if(b.dataset.pick){
        selectView('all');mode=b.dataset.pick;share=false;pick(b.dataset.place,true);menu.focus({preventScroll:true});
      }else if(b.dataset.layer){
        const index=[...b.parentElement.querySelectorAll('button')].indexOf(b);
        mode=b.dataset.layer;
        share=role==='agents';
        pick(b.dataset.area);
        $('#ra-compare').querySelectorAll('button')[index]?.focus({preventScroll:true});
      }else{
        const table=b.closest('#ra-rows');pick(b.dataset.area,!!table);
        if(table)chooser.focus({preventScroll:true});
        else [...$('#ra-ranking').children].find(x=>x.dataset.area===active.name)?.focus({preventScroll:true});
      }
    });
    $('#ra-lines').onchange=e=>{map.classList.toggle('no-lines',!e.target.checked);updateLink()};
    startViews();
    let small=map.clientWidth<450;
    new ResizeObserver(()=>{if(small!==(map.clientWidth<450)){small=!small;render()}}).observe(map);
  }
  $('.ra-blocks').innerHTML='<i></i>'.repeat(77);
  fetch('/assets/site-20261129/atlas-20261212.json').then(r=>r.json()).then(init).catch(()=>{
    map.textContent='The neighborhood layer is unavailable. The findings below remain available.';
    document.querySelectorAll('.ra-controls,.ra-rank,#ra-table,[data-pick]').forEach(n=>n.hidden=true);
  });
})();
(function(){
  const fmt=n=>Number.isFinite(n)?n.toLocaleString('en-US'):'—';
  function date(s){
    if(!s||!Number.isFinite(Date.parse(s)))return 'date unavailable';
    // Calendar dates already describe the local day. Only convert timestamps.
    const timeZone=/^\d{4}-\d{2}-\d{2}$/.test(s)?'UTC':'America/New_York';
    return new Date(s).toLocaleDateString('en-US',{timeZone,month:'short',day:'numeric',year:'numeric'});
  }
  const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const missing='<p class="ra-unavailable">Breakdown unavailable.</p>';
  const counts=(items,key)=>items.filter(r=>r&&typeof r[key]==='string'&&r[key].trim()&&Number.isSafeInteger(r.n)&&r.n>=0);
  const ranked=(items,key)=>counts(items,key).sort((a,b)=>b.n-a.n).slice(0,6);
  function filingTypes(items){
    const rows=ranked(items,'t');
    if(!rows.length)return missing;
    const max=Math.max(1,rows[0].n);
    return `<ol class="ra-types" role="list">${rows.map(r=>`<li>
      <span>${esc(r.t)}</span><b>${fmt(r.n)}</b>
      <i aria-hidden="true" style="--amount:${100*r.n/max}%"></i>
    </li>`).join('')}</ol>`;
  }
  function companies(items){
    const rows=ranked(items,'c');
    if(!rows.length)return missing;
    return `<table class="ra-companies"><thead><tr><th scope="col">Contractor</th><th scope="col">Filings</th></tr></thead>
      <tbody>${rows.map((r,i)=>`<tr><th scope="row"><span aria-hidden="true">${String(i+1).padStart(2,'0')}</span>${esc(r.c)}</th><td>${fmt(r.n)}</td></tr>`).join('')}</tbody></table>`;
  }
  function displayBand(label){
    const parts=label.replace(/k/g,'K').split('–');
    if(parts.length!==2)return parts.join('–');
    const unit=parts[1].match(/[KM]$/)?.[0]||'';
    const low=parts[0].replace(/(\d)$/,'$1'+unit);
    return low+'–'+(parts[1].startsWith('$')?'':'$')+parts[1];
  }
  let chosenBand;
  function valueChart(items){
    // The denominator is the displayed distribution. A bad row invalidates its shares.
    const rows=counts(items,'b');
    const total=rows.reduce((acc,r)=>acc+r.n,0);
    if(!total||!Number.isSafeInteger(total)||rows.length!==items.length||new Set(rows.map(r=>r.b)).size!==rows.length){
      return '<h3>Property values</h3>'+missing;
    }
    const colors=['#2a536e','#3a85b6','#087b72','#b96433','#87547c','#5364ab'];
    const previous=rows.findIndex(r=>r.b===chosenBand);
    const largest=rows.reduce((best,r,i)=>r.n>rows[best].n?i:best,0);
    const selected=previous<0?largest:previous;
    let start=0;
    const segments=rows.map((r,i)=>{
      const size=r.n*100/total;
      const segment=`<circle data-slice="${i}" cx="110" cy="110" r="87" pathLength="100" fill="none"
        stroke="${colors[i%colors.length]}" stroke-dasharray="${size-(rows.length===1?0:Math.min(size/10,0.48))} 100" stroke-dashoffset="-${start}"
        stroke-width="${i===selected?36:23}"/>`;
      start+=size;
      return r.n?segment:'';
    }).join('');
    const pct=r=>(r.n*100/total).toFixed(1)+'%';
    return `<div class="ra-values">
      <div class="ra-value-intro"><p class="ra-tag">Fort Lauderdale · Full index</p>
        <h3>Property values behind the filings</h3>
        <p><strong class="ra-selected-count">${fmt(rows[selected].n)}</strong> of ${fmt(total)} records fall in this range. A property can appear more than once.</p>
        <p class="ra-hint">Select a range to see its share.</p>
      </div>
      <div class="ra-wheel" aria-hidden="true">
        <svg viewBox="0 0 220 220" focusable="false"><g transform="rotate(-90 110 110)">${segments}</g></svg>
        <div><b>${pct(rows[selected])}</b><span>${esc(displayBand(rows[selected].b))}</span></div>
      </div>
      <div class="ra-bands" role="group" aria-label="Property value ranges">
        <div aria-hidden="true"><span>Property value</span><span>Records</span></div>
        ${rows.map((r,i)=>`<button type="button" aria-pressed="${selected===i}" data-band="${i}" data-share="${pct(r)}" aria-label="${esc(displayBand(r.b))}, ${fmt(r.n)} records, ${pct(r)}">
          <i aria-hidden="true" style="background:${colors[i%colors.length]}"></i>
          <span>${esc(displayBand(r.b))}</span><b>${fmt(r.n)}</b>
        </button>`).join('')}
      </div></div>`;
  }
  function wireValues(root,values){
    const buttons=root.querySelectorAll('[data-band]');
    const wheel=root.querySelector('.ra-wheel');
    if(!wheel)return;
    wheel.onclick=event=>{
      const slice=event.target.closest('[data-slice]');
      if(slice)buttons[Number(slice.dataset.slice)].click();
    };
    buttons.forEach((button,i)=>button.onclick=()=>{
      chosenBand=values[i].b;
      root.querySelector('.ra-selected-count').textContent=fmt(values[i].n);
      buttons.forEach(b=>b.setAttribute('aria-pressed',String(button===b)));
      root.querySelectorAll('[data-slice]').forEach(el=>el.setAttribute('stroke-width',Number(el.dataset.slice)===i?36:23));
      wheel.querySelector('b').textContent=button.dataset.share;
      wheel.querySelector('span').textContent=displayBand(chosenBand);
    });
  }
  let initial=true;
  window.fsResearch=({stats:s,ptypes,values,contractors,applicationDays:days,applicationWindowStamp,available,applicationTotal,updated,mappedStamp,nextMeeting,meetingStamp,verifiedCalendarEmpty,emptyMessage})=>{
    const root=document.querySelector('#graphic-desk');
    const peak=Math.max(1,...days.map(x=>x.value));
    const active=days.filter(x=>x.value>0).sort((a,b)=>b.value-a.value)[0];
    const chart=available?days.map(x=>`<div class="research-day${x===active?' ra-peak':''}" style="--n:${x.value*100/peak}%" title="${esc(x.label)} · ${fmt(x.value)} applications"><b>${fmt(x.value)}</b><i style="height:${x.value*100/peak}%"></i><span>${esc(x.label.replace('-','/'))}</span></div>`).join(''):'We couldn’t check the source. Please try again later.';
    const count=available?fmt(applicationTotal):'Unavailable';
    const coverage=s.permits_total>0&&Number.isSafeInteger(s.p_parcel)&&s.p_parcel>=0&&s.p_parcel<=s.permits_total?Math.round(100*s.p_parcel/s.permits_total)+'%':'—';
    const sum=Number.isSafeInteger(s.permits_total)&&Number.isSafeInteger(s.broward_docs)?s.permits_total+s.broward_docs:null;
    root.innerHTML=`<div class="ra-title" id="today"><div><p class="ra-tag">Fort Lauderdale &nbsp; / &nbsp; 14 calendar days</p><h2>Filing trends</h2></div><span>${esc(applicationWindowStamp)}</span></div>
    <article id="application-pulse">
      <h3>${available?`<span id="data-room-application-count" data-application-total>${count}</span> <span data-application-unit>permit applications</span>`:'Application count unavailable'}</h3>
      ${available?active?`<p>${fmt(active.value)} applications on ${esc(active.label.replace('-','/'))}, the busiest date in this window.</p>`:'<p>No applications returned in this window. Check coverage before drawing conclusions.</p>':'<p><span data-application-unit>Source check needed</span> · <span id="data-room-application-count">Unavailable</span></p>'}
      <div class="graphic-pulse ra-pulse" data-application-chart role="group" aria-label="${available?'Applications by filing date, month and day':'Application data unavailable'}">${chart}</div></article>
    <section id="property" aria-label="Full permit index">
      <article id="value-universe">${valueChart(values)}</article>
      <div class="ra-charts">
        <article id="trades-pulse"><h3>Most frequent filings</h3>
          <p>One project can generate several filings, including plan revisions.</p>${filingTypes(ptypes)}</article>
        <article id="operator-board"><h3>Contractors on file</h3>
          <p>These names appear most often in the permit index.</p>${companies(contractors)}</article>
      </div>
    </section>
    <p class="ra-credit" data-snapshot-date>${updated?'Full index · snapshot updated '+date(updated)+'.':'Indexed totals are temporarily unavailable.'} <span data-record-total>${fmt(sum)}</span> records across city permits and county instruments. <span data-parcel-coverage>${coverage}</span> of permits linked to parcels. <span data-recording-date>County recordings through ${date(s.broward_fresh)}</span>.</p>
    <div id="watch"><article id="meetings-watch"><div class="graphic-card__brand"><time>${esc(meetingStamp)}</time></div>
      <h3 class="graphic-card__dek">${esc(nextMeeting?nextMeeting.title:verifiedCalendarEmpty?emptyMessage:'Official calendar data is unavailable.')}</h3>
      <a href="/fort-lauderdale/meetings/">Check agendas &amp; hearings →</a></article></div>`;
    wireValues(root,values);
    const stamp=document.querySelector('#data-room-map-window');
    if(stamp)stamp.textContent=mappedStamp;
    if(initial){
      initial=false;
      const target=document.getElementById(location.hash.slice(1));
      if(target&&root.contains(target))target.scrollIntoView();
    }
  };
})();
