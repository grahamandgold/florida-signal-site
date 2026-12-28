(function(){
  'use strict';
  const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
  const R=window.FloridaSignalResearch;
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const fmt=n=>n.toLocaleString('en-US');
  const LIVE=['build','demo','alter','addition','pool','dock','window','roof','shutter','generator'];
  const HOME=['roof','window','pool','addition','shutter','generator'];
  // label, heading, what is counted, what a share is a share of
  const fields={
    build:['New construction','Where new construction is being proposed','Addresses with new construction applications'],
    demo:['Demolition','Where demolition is being proposed','Addresses with demolition applications'],
    paired:['Demolition and new construction','Addresses with both demolition and construction filings','Addresses with both applications in these dates'],
    plans:['Early planning requests','Where early planning requests are appearing','Parcels linked to preliminary planning requests','plots'],
    overlap:['Plans on vacant commercial land','Development plans on vacant commercial land','Parcels classified as vacant commercial in July that also have a preliminary planning request','plots'],
    vc:['Vacant commercial land','Where vacant commercial land is concentrated','Parcels classified as vacant commercial','plots'],
    vr:['Vacant residential land','Where vacant residential lots are concentrated','Parcels classified as vacant residential','plots'],
    vi:['Vacant industrial land','Where vacant industrial land is concentrated','Parcels classified as vacant industrial','plots'],
    alter:['Alterations','Where existing buildings are being altered','Addresses with alteration applications'],
    addition:['Additions','Where owners are applying to add on','Addresses with addition applications'],
    pool:['Pools and spas','Where pools and spas are being proposed','Addresses with pool, spa or fountain applications'],
    dock:['Waterfront work','Dock, seawall and other waterfront applications','Addresses with dock, boatlift, seawall or piling applications'],
    home:['Home and building improvements','Where owners are applying to improve their buildings','Addresses with roof, window, pool, addition, shutter or generator applications'],
    roof:['Re-roofing','Where owners are applying to replace roofs','Addresses with re-roofing applications'],
    window:['Windows and doors','Where owners are applying to replace windows and doors','Addresses with window or door applications'],
    impact:['Impact protection mentions','Impact protection in window and door filings','Addresses whose window or door description mentions “impact”','windowSnapshot'],
    shutter:['Shutters','Where storm shutter applications appear','Addresses with shutter applications'],
    generator:['Generators','Where generator applications appear','Addresses with generator applications']
  };
  const groups=[
    ['Development and redevelopment',['build','demo','paired']],
    ['Land and planning',['plans','overlap','vc','vr','vi']],
    ['Construction and improvements',['home','alter','addition','pool','dock']],
    ['Resilience and protection',['roof','window','impact','shutter','generator']]
  ];
  const SNAPSHOT={plans:'June 16 – Dec. 11, 2026',overlap:'June 16 – Dec. 11, 2026',impact:'Sept. 14 – Dec. 12, 2026',vc:'July 19, 2026',vr:'July 19, 2026',vi:'July 19, 2026'};
  const EDITION='Sept. 14 – Dec. 12, 2026';
  const PERIODS=[[7,'Last 7 days'],[30,'Last 30 days'],[90,'Last 90 days'],[180,'Last 180 days'],[365,'Last 12 months']];
  const menu=$('#ra-layer'),finder=$('#ra-hood'),hoods=$('#ra-hoods'),map=$('#ra-map'),views=$('#ra-view'),copy=$('#ra-copy');
  const period=$('#ra-period'),trendPeriod=$('#ra-trend-period'),from=$('#ra-from'),to=$('#ra-to');
  const byName=(a,b)=>a.name.localeCompare(b.name);
  const colors=['#25465c','#285777','#1b7896','#1eabae','#62e5cf'];
  let data=[],research=null,span=null,city={},active,mode='build',share=false,role='all',ready=false,local=false,near=false;
  const WHOLE=[2660,1400,1890,1710]; // The citywide map's frame.

  /* ---- One tool at a time. Every section keeps its own address, and Back works. ---- */
  const tools=$$('.ra [data-tool]'),nav=$$('.ra-nav a[href^="#"]');
  const HOMES={overview:'overview',neighborhoods:'neighborhoods','ra-table':'neighborhoods',places:'neighborhoods','ra-sequence':'neighborhoods','ra-paired':'neighborhoods',parcel:'parcel',
    today:'today',trends:'today',property:'today','value-universe':'today','application-pulse':'today','trades-pulse':'today','operator-board':'today',watch:'today','meetings-watch':'today','graphic-desk':'today','data-room-live-map':'map'};
  let tool='';
  function showTool(move){
    const id=decodeURIComponent(location.hash.slice(1)),q=new URLSearchParams(location.search);
    const next=HOMES[id]||tool||(['layer','area','view','days','dates'].some(k=>q.has(k))?'neighborhoods':q.has('parcel')?'parcel':'overview');
    const changed=next!==tool;tool=next;document.querySelector('.ra').dataset.open=tool;
    for(const el of tools)if(el.id!=='ra-live')el.hidden=!el.dataset.tool.split(' ').includes(tool)||(el.classList.contains('ra-views')&&!ready);
    const live=$('#data-room-live-map');if(live)live.hidden=tool!=='map';
    for(const a of nav)a.toggleAttribute('data-current',HOMES[a.hash.slice(1)]===tool);
    for(const a of nav)if(HOMES[a.hash.slice(1)]===tool)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current');
    const tab=$('.ra-nav a[data-current]'),bar=$('.ra-nav');if(tab)bar.scrollLeft=tab.offsetLeft-bar.offsetLeft-16;
    if(id==='ra-sequence')$('#ra-sequence').open=true;
    if(changed)window.dispatchEvent(new Event('resize')); // Maps measure themselves once they are visible.
    if(!move||!id)return;
    const whole=nav.some(a=>a.hash==='#'+id)||id==='overview';
    requestAnimationFrame(()=>{(whole?$('.ra-nav'):document.getElementById(id))?.scrollIntoView({block:'start'});});
  }
  addEventListener('hashchange',()=>showTool(true));
  document.addEventListener('click',e=>{const a=e.target.closest('a[href^="#"]');if(a&&a.hash===location.hash&&HOMES[a.hash.slice(1)])showTool(true);});
  showTool(!!location.hash);
  // The browser returns to the address's own element once the page finishes loading. Put the tool back at its top, unless the reader has moved.
  let moved=false;
  for(const type of ['wheel','touchmove','keydown'])addEventListener(type,()=>{moved=true;},{once:true,passive:true});
  addEventListener('load',()=>{if(!moved&&location.hash)showTool(true);});

  /* ---- Professional views: each opens on its own layer, chart and reading. ---- */
  const areaList=(key,names=[])=>()=>[...new Set([...ranked(key).slice(0,4).map(r=>r.name),...names,active.name])].slice(0,5).map(name=>[name,find(name)[key],key,name]);
  const mix=keys=>()=>keys.map(k=>[fields[k][0],active[k],k]);
  // Names, reasons and links come from profiles.json, which the homepage reads too. Only the charts live here.
  const charts={
    residents:{chart:'What’s been filed there',unit:()=>active.name,series:mix(['build','demo','alter','pool','roof'])},
    investors:{chart:'Signs of change',unit:()=>active.name,series:mix(['paired','demo','build','alter','plans'])},
    agents:{chart:'Addresses with improvement applications',unit:'By area',series:areaList('home')},
    developers:{chart:'Development signals',unit:()=>active.name,series:mix(['build','demo','paired','plans'])},
    brokers:{chart:'Commercial land and plans',unit:()=>active.name,series:mix(['vc','plans','overlap'])},
    contractors:{chart:'Applications by type of work',unit:'Citywide',city:true,series:()=>LIVE.slice().sort((a,b)=>city[b].applications-city[a].applications).slice(0,6).map(k=>[fields[k][0],city[k].applications,k])},
    design:{chart:'Site and structural work',unit:()=>active.name,series:mix(['dock','build','addition','alter','plans'])},
    'land-use':{chart:'Parcels with early requests',unit:'By area',series:areaList('plans')}
  };
  const profiles=Object.fromEntries(Object.entries(JSON.parse($('#ra-profiles').textContent)).map(([id,p])=>[id,{...p,...charts[id]}]));
  const find=name=>data.find(r=>r.name===name);
  const ranked=key=>data.filter(r=>r[key]>0).sort((a,b)=>b[key]-a[key]||byName(a,b));
  const list=names=>names.length<2?names[0]||'':names.slice(0,-1).join(', ')+' and '+names.at(-1);
  const isLive=key=>!SNAPSHOT[key];
  const datesFor=key=>SNAPSHOT[key]||(span?R.dates(span.start,span.end):EDITION);

  function recount(){
    if(!research)return;
    const t=Object.fromEntries(LIVE.map(k=>[k,R.tally(research,k,span.start,span.end)]));
    const pair=R.both(research,'build','demo',span.start,span.end);
    const union=(keys,pick)=>keys.reduce((s,k)=>{for(const v of pick(t[k]))s.add(v);return s;},new Set()).size;
    city=Object.fromEntries(LIVE.map(k=>[k,{applications:t[k].applications,addresses:t[k].addresses}]));
    city.paired={addresses:pair.addresses};
    city.home={addresses:union(HOME,x=>x.places)};
    for(const r of data){
      for(const k of LIVE){r[k]=t[k].areas[r.i];r['n_'+k]=t[k].areaApplications[r.i];}
      r.paired=pair.areas[r.i];
      r.home=union(HOME,x=>x.sets[r.i]);
      r.work=union(LIVE,x=>x.sets[r.i]);
    }
  }
  function setSpan(choice){
    const next=research&&R.window(research,choice);
    if(!next)return false;
    span={...next,choice:String(choice)};
    for(const el of [period,trendPeriod])el.value=/_/.test(span.choice)?'custom':span.choice;
    $('#ra-custom').hidden=period.value!=='custom';
    from.value=span.start;to.value=span.end;
    recount();return true;
  }
  function changeOf(layer,area=-1){
    const count=layer==='all'?(a,b)=>R.filings(research,a,b):area<0?(a,b)=>R.tally(research,layer,a,b).applications:(a,b)=>R.tally(research,layer,a,b).areaApplications[area];
    return R.compare(research,layer,span.start,span.end,count);
  }
  function renderTrends(){
    if(!research)return;
    $('#ra-trend-dates').textContent=R.dates(span.start,span.end);
    const rows=LIVE.map(k=>[k,changeOf(k)]).sort((a,b)=>b[1].now-a[1].now);
    const top=Math.max(1,...rows.map(([,c])=>Math.max(c.now,c.before||0)));
    const word=c=>c.reason==='early'?'No comparison':c.reason==='gap'?'Records missing':!c.change?'No change':c.percent===null?(c.change>0?'+':'−')+Math.abs(c.change)+', small numbers':Math.abs(c.percent)<10?'About the same':(c.percent>0?'Up ':'Down ')+Math.abs(c.percent)+'%';
    $('#ra-trend-rows').innerHTML=rows.map(([k,c])=>`<tr><th scope="row"><a href="?layer=${k}&amp;${query()}#neighborhoods">${esc(fields[k][0])}</a></th><td><i aria-hidden="true" style="--extent:${c.now*100/top}%"></i>${opener(k,c.now,span.start,span.end)}</td><td>${c.before===null?'—':opener(k,c.before,c.from,c.to)}</td><td>${word(c)}</td></tr>`).join('');
    const first=rows[0][1];
    $('#ra-trend-note').textContent='Applications by type of work'+(first.reason==='early'?'. The period before starts too early for a fair comparison.':', next to '+R.dates(first.from,first.to)+'.');
    const held=rows.find(([,c])=>c.reason==='gap');
    $('#ra-trend-gaps').textContent=held?'“Records missing” covers '+R.dates(...held[1].gap)+'.':'';
    const all=R.filings(research,span.start,span.end);
    $('#ra-trend-all').innerHTML=`The city’s permit system logged ${opener('all',all,span.start,span.end,'filings')} of every kind in these dates.`;
  }
  // A count that opens the filings it adds up.
  const opener=(layer,n,from,to,unit='')=>n?`<button type="button" class="ra-count" data-records="${esc(JSON.stringify({layer,from,to,applications:n}))}" aria-label="${fmt(n)} ${unit||fields[layer][0].toLowerCase()+' applications'}, ${esc(R.dates(from,to))}. See them">${fmt(n)}${unit?' '+unit:''}</button>`:'0';
  const query=()=>span?(/_/.test(span.choice)?'dates=':'days=')+span.choice:'';
  function viewURL(){
    const url=new URL('/research/',location.origin);
    if(role!=='all')url.searchParams.set('view',role);
    url.searchParams.set('layer',mode);
    if(local)url.searchParams.set('area',active.name);
    if(span&&isLive(mode))url.searchParams.set(...query().split('='));
    if(share)url.searchParams.set('measure','share');
    if(!$('#ra-lines').checked)url.searchParams.set('lines','off');
    url.hash='neighborhoods';
    return url.href;
  }
  function updateLink(){copy.href=viewURL();copy.textContent='Copy link to this view';}
  // Keep a refresh, a bookmark and the Back button on the reader's own view.
  function remember(){if(tool==='neighborhoods'||tool==='overview')history.replaceState(null,'',tool==='overview'?viewURL().replace('#neighborhoods','#overview'):viewURL());}
  function drawComparison(){
    const profile=profiles[role],box=$('#ra-compare');
    $('#ra-top-five').hidden=!!profile.series;
    box.hidden=!profile.series;
    if(!profile.series)return;
    if(profile.city&&!research){box.innerHTML='<p class="ra-context">Citywide counts are unavailable right now.</p>';return;}
    const items=profile.series(),max=Math.max(1,...items.map(x=>x[1]||0));
    const unit=typeof profile.unit==='function'?profile.unit():profile.unit;
    const buttons=items.map(([label,value,key,place=active.name])=>
      `<button type="button" data-area="${esc(place)}" data-layer="${key}" aria-pressed="${mode===key&&place===active.name}"><span>${esc(label)}</span><i aria-hidden="true" style="--extent:${(value||0)*100/max}%"></i><b>${fmt(value||0)}</b></button>`);
    const mixed=new Set(items.map(x=>datesFor(x[2]))).size>1;
    box.innerHTML=`<div class="ra-caption"><span>${esc(profile.chart)}</span><span>${esc(unit)}</span></div>${buttons.join('')}<p class="ra-context">${mixed?'Applications cover '+esc(datesFor('build'))+'. Planning and land figures are fixed snapshots with their own dates. ':esc(datesFor(items[0][2]))+'. '}Choose a row to map it.</p>`;
  }
  function selectView(name,params){
    role=Object.hasOwn(profiles,name)?name:'all';
    const profile=profiles[role],layer=params?.get('layer');
    mode=Object.hasOwn(fields,layer)?layer:profile.layer;
    share=!!layer&&params.get('measure')==='share';
    views.value=role;$('.ra').dataset.role=role;
    document.dispatchEvent(new CustomEvent('fs:view',{detail:role})); // The opening picture follows.
    for(const el of $('#ra-professions').children)el.setAttribute('aria-pressed',String(el.value===role));
    $('#ra-why').innerHTML=profile.why?`<b>${esc(profile.promise)}</b> ${esc(profile.why)}`:'';
    const also=$('#ra-also');also.hidden=!profile.also;
    also.innerHTML=profile.also?profile.also.map(([t,h,n])=>`<a href="${h.startsWith('?')?'/research/':''}${h}"><b>${esc(t)}</b>${esc(n)}</a>`).join(''):'';
    // A named neighborhood stays chosen while the reader changes views.
    const place=params?params.get('area'):local?active?.name:'';
    pick(find(place)?place:ranked(mode)[0]?.name,{chosen:!!find(place)});
  }
  function render(){
    const [,heading,what,den='work']=fields[mode];
    const land=den==='plots',threshold=land?100:10;
    const score=r=>!share?r[mode]:r[den]>=threshold?r[mode]*100/r[den]:null;
    const display=v=>v===null?'—':share?v.toFixed(share&&land?2:0)+'%':fmt(v);
    const one=land?'parcel':'address',many=land?'parcels':'addresses';
    const count=n=>fmt(n)+' '+(n===1?one:many);
    const basis=land?'parcels in July':den==='windowSnapshot'?'addresses with window or door applications':'addresses that filed any of the types we map';
    const sorted=data.slice().sort((a,b)=>(score(b)??-1)-(score(a)??-1)||byName(a,b));
    const top=score(sorted[0])||1,positive=sorted.filter(r=>score(r)>0);
    const lead=positive.filter(r=>score(r)===score(positive[0]));
    const total=isLive(mode)?city[mode]?.addresses:undefined;
    $('#ra-question').textContent=local?fields[mode][0]+' in '+active.name:heading;
    $('#ra-scope').textContent=local?active.name:'Fort Lauderdale';
    const leaders=!positive.length?'No matching records in these dates.':
      lead.length>4?`${lead.length} areas are tied at ${share?display(top):count(top)}.`:
      `${list(lead.map(r=>r.name))} ${lead.length>1?(lead.length===2?'both have':'each have')+' the most':share?'has the highest share':'has the most'}: ${share?display(top):count(top)}${!share&&total?`. Citywide, ${count(total)}`:''}.`;
    $('#ra-finding').textContent=local?standing(positive,score,display,count):leaders;
    $('#ra-city-line').hidden=!local;const next=positive.find(r=>r!==active&&!lead.includes(r))||positive.find(r=>r!==active),alone=lead.length===1&&lead[0]===active,peers=next?positive.filter(r=>score(r)===score(next)):[];
    $('#ra-city-line').textContent=!local?'':alone&&next?`${peers.length>3?peers.length+' areas are':list(peers.map(r=>r.name))+(peers.length>1?' are':' is')} next${peers.length>1?', with ':': '}${share?display(score(next)):count(score(next))}${peers.length>1?' each':''}.${!share&&total?` Citywide, ${count(total)}.`:''}`:leaders;
    $('#ra-dates').textContent=datesFor(mode);
    $('#ra-unit').textContent=share?`Share: of the ${basis}, the part with this kind of ${land?'record':'work'}. It puts small and large areas on the same scale. Areas with fewer than ${threshold} are hatched.`:
      `Count: ${what.charAt(0).toLowerCase()+what.slice(1)}.${land?'':' Each address counts once, however many applications it has.'}`;
    period.disabled=!isLive(mode);$('#ra-period-label').title=isLive(mode)?'':'This layer is a fixed snapshot';
    const change=$('#ra-change');change.hidden=!research&&isLive(mode);
    if(!isLive(mode))change.textContent='This layer is a fixed snapshot with its own dates, so the date menu doesn’t change it.';
    else if(research&&LIVE.includes(mode)){const c=changeOf(mode,local?active.i:-1);change.textContent=`${local?active.name:'Citywide'} applications: ${fmt(c.now)}. ${R.sentence(c,span.days)}`;}
    else change.textContent='';
    $('#ra-col').textContent=share?'Share':land?'Parcels':'Addresses';
    menu.value=mode;finder.value=local?active.name:'';$('#ra-city').hidden=!local;
    $('#ra-volume').setAttribute('aria-pressed',String(!share));
    $('#ra-share').setAttribute('aria-pressed',String(share));
    for(const r of data){
      const n=score(r);
      r.el.setAttribute('fill',n===null?'url(#ra-hatch)':colors[n===0?0:Math.ceil(n/top*4)]);
      r.el.setAttribute('class',r===active?'ra-selected':'');
      r.el.firstChild.textContent=r.name+': '+display(n);
    }
    $('.ra-polys').append(active.el);
    // Labels name only the selected area and the five in the ranking beside the map.
    const annotated=[],labels=$('.ra-annotations');
    labels.replaceChildren();
    if(!local)near=false;
    const box=frame(),scale=map.clientWidth<450?1.72:1;
    map.querySelector('svg').setAttribute('viewBox',box.join(' '));map.classList.toggle('ra-near',near);map.style.setProperty('--k',box[2]/WHOLE[2]);
    $('#ra-zoom').hidden=!local;$('#ra-zoom').textContent=near?'Show the whole city':'Zoom to '+active.name;
    if(near)closeLabels(labels,box,scale,display,score);
    else for(const r of [active,...positive.slice(0,5)]){
      if(!r||annotated.includes(r)||annotated.length>=4)continue;
      const y=r.y,left=r.x<3660;
      const tag=r.name+'  '+display(score(r));
      const w=Math.min(1650,(tag.length*20+54)*scale);
      if(annotated.length&&(annotated.some(o=>Math.abs(o.y-y)<104*scale)||w>1020))continue;
      const onLeft=left ? r.x-w>2740 || r.x+w>4440 : r.x+w>4440 && r.x-w>2740;
      const x=onLeft?Math.max(2690,r.x-w-65):Math.min(4510-w,r.x+65);
      const color=r===active?'#ffd185':'#f4fcff';
      labels.insertAdjacentHTML('beforeend',`<g transform="translate(0 ${y})"><line x1="${r.x}" x2="${onLeft?x+w:x}" stroke="${color}" stroke-width="5"/><circle cx="${r.x}" r="12" fill="${color}" stroke="#071827" stroke-width="5"/><rect x="${x}" y="${-34*scale}" rx="12" width="${w}" height="${68*scale}" fill="#071827" stroke="${r===active?color:'#537387'}" stroke-width="3"/><text x="${x+w/2}" y="${13*scale}" text-anchor="middle" font-size="${Math.min(38*scale, (w-28)*1.8/tag.length)}" fill="${color}">${esc(tag)}</text></g>`);
      annotated.push(r);
    }
    $('#ra-key').innerHTML=`<span>0</span>${colors.map(c=>`<i style="background:${c}"></i>`).join('')}<span>${display(positive.length?top:0)}</span>${share?'<span class="ra-hatched">Too few to compare</span>':''}`;
    const row=r=>`<button type="button" data-area="${esc(r.name)}" aria-pressed="${r===active}"><span>${esc(r.name)}</span><i aria-hidden="true" style="--extent:${100*(score(r)??0)/top}%"></i><b>${display(score(r))}</b></button>`;
    const at=positive.indexOf(active),around=local&&at>4;
    $('#ra-rank-title').textContent=around?`Where ${active.name} ranks`:'Highest five';
    $('#ra-ranking').innerHTML=(around?[positive[0],...positive.slice(Math.max(1,Math.min(at-2,positive.length-4)),Math.max(1,Math.min(at-2,positive.length-4))+4)]:positive.slice(0,5)).map(row).join('');
    const tied=around?0:positive.length>5&&score(positive[5])===score(positive[4])?positive.slice(5).filter(r=>score(r)===score(positive[4])).length:0;
    $('#ra-ties').hidden=!tied;
    $('#ra-ties').textContent=tied?`${tied} more ${tied===1?'area is':'areas are'} tied at ${display(score(positive[4]))}.`:'';
    $('#ra-rows').innerHTML=sorted.map(row).join('');
    const files=active['n_'+mode],part=total?active[mode]/total:0;
    const reading=`${active.name}: ${count(active[mode])}`+(research&&LIVE.includes(mode)&&files>active[mode]?` and ${fmt(files)} applications`:'')+
      (share?` out of ${fmt(active[den])} ${basis}.`:total&&active[mode]?`, ${part<.01?'under 1%':Math.round(part*100)+'%'} of the citywide total.`:'.')+
      (mode==='plans'&&active.overlap?` ${active.overlap} ${active.overlap===1?'was':'were'} also classified as vacant commercial land in July.`:'');
    $('#ra-reading').textContent=reading;$('#ra-reading').hidden=local;
    openers(total);beside();findingsFor();
    drawComparison();
    renderTrends();
    updateLink();
    map.querySelector('svg').setAttribute('aria-label',heading+'. '+reading+' Use the neighborhood menu or the ranked list to explore.');
  }
  function pick(name,{focus=false,chosen=false}={}){
    active=find(name)||ranked(mode)[0]||data[0];local=chosen;
    render();
    document.dispatchEvent(new CustomEvent('fs:neighborhood',{detail:{name:local?active.name:'',title:$('#ra-question').textContent+', '+datesFor(mode),ref:viewURL()}}));
    if(focus)$('#neighborhoods').scrollIntoView({block:'start'});
  }

  /* ---- One neighborhood at a time: its count, its place among the 86, its other work and its findings. ---- */
  const ordinal=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th');
  function standing(positive,score,display,count){
    const n=score(active);
    if(n===null)return 'Too few filings here to state a fair share.';
    if(!n)return 'None on record here for these dates. That’s what the records we have show, not proof that nothing happened.';
    const ahead=positive.filter(r=>score(r)>n).length,same=positive.filter(r=>score(r)===n).length;
    return `${share?display(n):count(n)}. ${same>1?'Tied for':'Ranks'} ${ordinal(ahead+1)} of the 86 neighborhoods.`;
  }
  // The filings behind the numbers on screen: the same place, dates and kind of work.
  function openers(total){
    const button=$('#ra-open'),parts=mode==='home'?HOME:[mode],live=isLive(mode)&&research;
    const files=!live||mode==='paired'?null:local?mode==='home'?HOME.reduce((n,k)=>n+active['n_'+k],0):active['n_'+mode]:mode==='home'?HOME.reduce((n,k)=>n+city[k].applications,0):city[mode].applications;
    const places=live?local?active[mode]:total:local?active[mode]:data.reduce((n,r)=>n+r[mode],0);
    button.hidden=!places;
    button.dataset.records=JSON.stringify({layer:mode,...(local?{area:active.official.trim(),place:active.name}:{}),from:live?span.start:'',to:live?span.end:'',dates:datesFor(mode),applications:live?files:null,addresses:live?places:null,...(live||!parts.length?{}:{count:places,unit:['plans','overlap','vc','vr','vi'].includes(mode)?'parcels':'addresses'})});
    button.textContent=files?`See the ${files===1?'application':fmt(files)+' applications'}`:live?`See the ${fmt(places)} ${places===1?'address':'addresses'}`:'About these records';
  }
  function beside(){
    const box=$('#ra-local');box.hidden=!local||!research;
    if(box.hidden)return;
    const rows=LIVE.filter(k=>active[k]).sort((a,b)=>active[b]-active[a]||fields[a][0].localeCompare(fields[b][0])).slice(0,6),top=Math.max(1,...rows.map(k=>active[k]));
    $('#ra-local-title').textContent=`What’s been filed in ${active.name}`;
    $('#ra-local-dates').textContent=R.dates(span.start,span.end);
    $('#ra-local-rows').innerHTML=rows.map(k=>`<button type="button" data-area="${esc(active.name)}" data-layer="${k}" aria-pressed="${mode===k}"><span>${esc(fields[k][0])}</span><i aria-hidden="true" style="--extent:${active[k]*100/top}%"></i><b>${fmt(active[k])}</b></button>`).join('')||'<p class="ra-context">None of the kinds of work we map were filed here in these dates, in the records we have.</p>';
  }
  function frame(){
    if(!near||!active?.el)return WHOLE;
    const b=active.el.getBBox(),pad=1.9,w=Math.min(WHOLE[2],Math.max(420,b.width*pad,b.height*pad*WHOLE[2]/WHOLE[3])),h=w*WHOLE[3]/WHOLE[2];
    return [b.x+b.width/2-w/2,b.y+b.height/2-h/2,w,h].map(v=>Math.round(v*10)/10);
  }
  function closeLabels(labels,[x,y,w,h],scale,display,score){
    const k=w/WHOLE[2],size=38*scale*k,placed=[];
    for(const r of [active,...data.filter(r=>r!==active).sort((a,b)=>(score(b)??-1)-(score(a)??-1))]){
      const b=r.el.getBBox(),cx=b.x+b.width/2,cy=b.y+b.height/2,half=(r.name.length*size*.27);
      if(cx-half<x||cx+half>x+w||cy-size*2<y||cy+size*2>y+h||placed.length>7||placed.some(p=>Math.abs(p.cy-cy)<size*2.7&&Math.abs(p.cx-cx)<p.half+half+size*.6))continue;
      placed.push({cx,cy,half});
      labels.insertAdjacentHTML('beforeend',`<text x="${cx}" y="${cy-size*.15}" text-anchor="middle" font-size="${size}" fill="${r===active?'#ffd185':'#f4fcff'}" style="stroke-width:${(r===active?12:7)*k*scale}px">${esc(r.name)}<tspan x="${cx}" dy="${size*1.15}">${display(score(r))}</tspan></text>`);
    }
  }
  // The three findings, for the chosen neighborhood. Their dates and limits stay the same.
  const original=new Map();
  function findingsFor(){
    const WORDS=['No','One','Two','Three','Four','Five','Six','Seven','Eight','Nine'],word=n=>WORDS[n]||fmt(n),name=active.name;
    $('#ra-reveal').textContent=local?name:'Fort Lauderdale';
    const most=k=>{const first=[...data].sort((a,b)=>b[k]-a[k]||byName(a,b))[0];return first===active?' That’s the most of any neighborhood.':first[k]?` ${first.name} has the most, with ${fmt(first[k])}.`:'';};
    const put=(id,make)=>{
      const card=document.querySelector(id);if(!card)return;
      const head=card.querySelector('h3'),text=card.querySelector('[data-finding-text],[data-paired-text]'),tag=card.querySelector('.ra-tag'),art=card.querySelector('.ra-blocks,.ra-stack,.ra-compare');
      const see=card.querySelector('[data-records]');
      if(!local&&!original.has(id))return;
      if(!original.has(id))original.set(id,{head:head.textContent,text:text.textContent,tag:tag.textContent,art:art?.innerHTML,ask:see?.dataset.records,see:see?.textContent});
      const was=original.get(id);
      if(!local){head.textContent=was.head;text.textContent=was.text;tag.textContent=was.tag;if(art){art.innerHTML=was.art;art.hidden=false;}if(see){see.dataset.records=was.ask;see.textContent=was.see;see.hidden=false;}return;}
      const now=make(was);
      head.textContent=now.head;text.textContent=now.text;tag.textContent=was.tag.replace(/^.*?, /,name+', ');
      if(art){art.innerHTML=now.art||'';art.hidden=!now.art;}
      if(see){const ask=JSON.parse(was.ask);see.hidden=!now.n;see.dataset.records=JSON.stringify({...ask,area:active.official.trim(),place:name,applications:null,addresses:now.n});see.textContent=`See the ${now.n===1?'address':fmt(now.n)+' addresses'}`;}
    };
    put('[data-finding="planning.vacant"]',was=>{const n=active.plans,m=active.overlap,v=active.vc;return{
      head:n?`${word(n)} ${name} ${n===1?'parcel is':'parcels are'} tied to early planning requests`:`No early planning requests on record in ${name}`,
      text:(n?m?`${m===n?n===1?'It was':'All were':word(m)+(m===1?' was':' were')} classified as vacant commercial land in July.`:'None was classified as vacant commercial land in July.':'')+most('plans'),
      art:v&&v<=77&&m?Array.from({length:v},(_,i)=>`<i style="background:${i<m?'#ffcf78':'#29516a'}"></i>`).join(''):''}});
    put('[data-finding="impact.mentions"]',was=>{const n=active.impact,all=active.windowSnapshot;return{
      head:all?`${n===all&&n>1?'All '+fmt(n):fmt(n)} of ${fmt(all)} ${name} ${all===1?'address':'addresses'} with window or door filings ${n===1?'mentions':'mention'} impact protection`:`No window or door filings on record in ${name}`,
      n,text:`Citywide: ${was.head}.`,
      art:all?`<span style="--w:100%">${fmt(all)} with window or door filings</span><span style="--w:${n*100/all}%">${fmt(n)} mention impact</span>`:''}});
    if(research)put('#ra-paired',was=>{const w=R.window(research,90),i=active.i,b=R.tally(research,'build',w.start,w.end).areas[i],d=R.tally(research,'demo',w.start,w.end).areas[i],n=R.both(research,'build','demo',w.start,w.end).areas[i],top=Math.max(b,d,1);return{
      head:`${word(n)} ${name} ${n===1?'address has':n?'addresses have':'address has'} both demolition and construction filings`,
      n,text:`Citywide: ${was.head}.`+(n?' Both filings at one address can mean a full rebuild.':''),
      art:b||d?[['New construction',b],['Demolition',d],['Both filings',n]].map(([t,v])=>`<span style="--w:${v*100/top}%">${t} <b>${fmt(v)}</b></span>`).join(''):''}});
  }

  /* ---- Find one of the 86 by typing. ---- */
  function finding(){
    const options=[...data].sort(byName),flat=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();let at=-1,shown=[];
    const close=()=>{hoods.hidden=true;finder.setAttribute('aria-expanded','false');finder.removeAttribute('aria-activedescendant');at=-1;};
    const mark=i=>{at=(i+shown.length)%shown.length;[...hoods.children].forEach((li,n)=>li.setAttribute('aria-selected',String(n===at)));finder.setAttribute('aria-activedescendant','ra-hood-'+at);hoods.children[at].scrollIntoView({block:'nearest'});};
    const choose=r=>{close();pick(r.name,{chosen:true});remember();$('#ra-said').textContent=$('#ra-question').textContent+'. '+$('#ra-finding').textContent;};
    const list=()=>{
      const typed=local&&finder.value===active.name?'':flat(finder.value);
      shown=options.filter(r=>flat(r.name).includes(typed)||flat(r.official).includes(typed)).sort((a,b)=>flat(b.name).startsWith(typed)-flat(a.name).startsWith(typed)||byName(a,b));
      hoods.replaceChildren(...shown.map((r,i)=>{const li=document.createElement('li');li.id='ra-hood-'+i;li.setAttribute('role','option');li.setAttribute('aria-selected','false');const b=document.createElement('b');b.textContent=fmt(r[mode]||0);li.append(r.name,b);li.onpointerdown=e=>{e.preventDefault();};li.onclick=()=>choose(r);return li;}));
      if(!shown.length){const li=document.createElement('li');li.className='ra-none';li.textContent='No neighborhood by that name. Our counts cover Fort Lauderdale only.';hoods.append(li);}
      hoods.hidden=false;finder.setAttribute('aria-expanded','true');at=-1;finder.removeAttribute('aria-activedescendant');
    };
    finder.onfocus=()=>{finder.select();list();};finder.oninput=list;finder.onclick=()=>{if(hoods.hidden)list();};
    finder.onblur=()=>{close();finder.value=local?active.name:'';};
    finder.onkeydown=e=>{
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(hoods.hidden)list();if(shown.length)mark(at<0?(e.key==='ArrowDown'?0:shown.length-1):at+(e.key==='ArrowDown'?1:-1));}
      else if(e.key==='Enter'){e.preventDefault();const r=shown[at]||(shown.length===1||flat(shown[0]?.name||'')===flat(finder.value)?shown[0]:null);if(r&&!hoods.hidden)choose(r);}
      else if(e.key==='Escape'&&!hoods.hidden){e.preventDefault();close();}
    };
    $('#ra-city').onclick=()=>{near=false;pick(ranked(mode)[0]?.name);remember();finder.focus({preventScroll:true});close();};
    $('#ra-zoom').onclick=()=>{near=!near;render();};
  }
  function paired(){
    // The third finding is recounted with the map, always over the last 90 full days.
    if(!research)return;
    const w=R.window(research,90),pair=R.both(research,'build','demo',w.start,w.end),b=R.tally(research,'build',w.start,w.end),d=R.tally(research,'demo',w.start,w.end);
    const best=Math.max(...pair.areas),where=data.filter(r=>pair.areas[r.i]===best&&best).map(r=>r.name).sort();
    if(!pair.addresses)return;
    $('[data-paired-dates]').textContent='Citywide, '+R.dates(w.start,w.end);
    const n=pair.addresses,words=['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine'];
    $('[data-paired-title]').textContent=`${words[n]||fmt(n)} ${n===1?'address has':'addresses have'} both demolition and construction filings`;
    const top=Math.max(b.addresses,d.addresses);
    $('[data-paired-bars]').innerHTML=[['New construction',b.addresses],['Demolition',d.addresses],['Both filings',n]].map(([t,v])=>`<span style="--w:${v*100/top}%">${t} <b>${fmt(v)}</b></span>`).join('');
    $('[data-paired-text]').textContent=(where.length&&where.length<4?`${list(where)} ${where.length>1?'have':'has'} the most, with ${best}${where.length>1?' each':''}. `:'')+'Both filings at one address can mean a full rebuild.';
    if(where[0])$('[data-pick=paired]').dataset.place=where[0];
    $('#ra-paired [data-records]').dataset.records=JSON.stringify({layer:'paired',from:w.start,to:w.end,addresses:pair.addresses});
    $('#ra-paired [data-records]').textContent=`See the ${fmt(pair.addresses)} addresses`;
  }
  function init(rows,file){
    if(rows.length!==86)throw Error('Incomplete areas');
    data=rows;research=file;
    if(file?.fixed){
      R.useFixed(file,rows);
      for(const [key,part] of Object.entries({plans:'plans',overlap:'plans',impact:'impact',vc:'land',vr:'land',vi:'land'}))SNAPSHOT[key]=R.fixedDates(file,part);
    }
    if(file){window.fsResearchThrough=file.through;document.dispatchEvent(new Event('fs-research-file'));}
    for(const r of data){r.windowSnapshot=r.window;r.i=file?file.areas.indexOf(r.official.trim()):-1;}
    if(file&&data.some(r=>r.i<0))research=null;
    if(!research)delete fields.home;
    menu.innerHTML=groups.map(([label,keys])=>`<optgroup label="${esc(label)}">${keys.filter(k=>fields[k]).map(k=>`<option value="${k}">${esc(fields[k][0])}</option>`).join('')}</optgroup>`).join('');
    if(!research)profiles.agents.layer='roof';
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
      el.addEventListener('click',()=>{pick(r.name,{chosen:true});remember();});
      $('.ra-polys').append(el);
      r.el=el;
    }
    const params=new URLSearchParams(location.search);
    if(research){
      // Offer only the lengths the comparable records cover in full.
      const options=PERIODS.filter(([n])=>R.window(research,n).start>=research.from).map(([n,t])=>`<option value="${n}">${t}</option>`).join('')+'<option value="custom">Choose dates…</option>';
      period.innerHTML=trendPeriod.innerHTML=options;
      for(const el of [from,to]){el.min=research.from;el.max=research.through;}
      const asked=params.get('dates')||params.get('days')?.replace(/^182$/,'180');
      if(!(asked&&(/_/.test(asked)||PERIODS.some(([n])=>String(n)===asked))&&setSpan(asked)&&span.start>=research.from))setSpan(90);
      const choose=el=>{
        if(el.value==='custom'){
          $('#ra-custom').hidden=false;period.value=trendPeriod.value='custom';
          if(el===trendPeriod){location.hash='neighborhoods';requestAnimationFrame(()=>from.focus());}else from.focus();
        }else{setSpan(el.value);render();remember();}
      };
      period.onchange=()=>choose(period);trendPeriod.onchange=()=>choose(trendPeriod);
      from.onchange=to.onchange=()=>{
        const bad=!setSpan(from.value+'_'+to.value);
        for(const el of [from,to])el.setAttribute('aria-invalid',String(bad));
        if(!bad){render();remember();}else $('#ra-change').textContent=`Choose two dates between ${R.ap(research.from)} and ${R.ap(research.through)}, in order.`;
      };
      for(const el of $$('[data-research-through]'))el.textContent=R.ap(research.through);
      $('#ra-method-dates').textContent=`They run from ${R.ap(research.from)} through ${R.ap(research.through)}, the last full day collected.`;
      paired();
    }else{
      $('#ra-period-label').hidden=true;
      for(const el of $$('[data-research-through]'))el.textContent='Dec. 12, 2026';
      $('#ra-trend-rows').innerHTML='<tr><td colspan="4">These counts didn’t load. This isn’t a report of zero activity. Try again in a minute.</td></tr>';
      $('#ra-method-dates').textContent='Today’s file didn’t load, so the map shows our Dec. 12 snapshot.';
    }
    finding();
    menu.onchange=()=>{mode=menu.value;pick(role==='all'&&!local?ranked(mode)[0]?.name:active.name,{chosen:local});remember();};
    $('#ra-share').onclick=()=>{share=true;render();remember();};
    $('#ra-volume').onclick=()=>{share=false;render();remember();};
    $('#ra-reset').onclick=()=>{if(research)setSpan(90);$('#ra-lines').checked=true;map.classList.remove('no-lines');local=near=false;selectView('all');history.replaceState(null,'','/research/#'+(tool==='overview'?'overview':'neighborhoods'));};
    $('.ra').addEventListener('click', e=>{
      const b=e.target.closest('[data-area],[data-pick]');
      if(!b)return;
      if(b.dataset.pick){
        const here=local?active.name:'';role='all';selectView('all');mode=b.dataset.pick;share=false;if(research&&mode==='paired')setSpan(90);pick(here||b.dataset.place,{focus:true,chosen:!!here});menu.focus({preventScroll:true});
      }else if(b.dataset.layer){
        const from=b.parentElement.id,index=[...b.parentElement.querySelectorAll('button')].indexOf(b);
        mode=b.dataset.layer;share=false;
        pick(b.dataset.area,{chosen:local||b.dataset.area!==ranked(mode)[0]?.name});
        document.getElementById(from)?.querySelectorAll('button')[index]?.focus({preventScroll:true});
      }else{
        const table=b.closest('#ra-rows');pick(b.dataset.area,{focus:!!table,chosen:true});
        if(table)$('#ra-city').focus({preventScroll:true});
        else [...$('#ra-ranking').children].find(x=>x.dataset.area===active.name)?.focus({preventScroll:true});
      }
      remember();
    });
    $('#ra-lines').onchange=e=>{map.classList.toggle('no-lines',!e.target.checked);updateLink();remember();};
    // The homepage remembers a chosen view in this browser. Both pages use the same one.
    const KEY='fs-view',keep=v=>{try{v==='all'?localStorage.removeItem(KEY):localStorage.setItem(KEY,v)}catch{}},kept=()=>{try{return localStorage.getItem(KEY)}catch{return null}};
    for(const {value,text} of views.options){
      const button=document.createElement('button');
      button.type='button';button.value=value;button.textContent=text;
      button.onclick=()=>{selectView(value);remember();keep(value);};
      $('#ra-professions').append(button);
    }
    views.onchange=()=>{selectView(views.value);remember();keep(views.value);};
    copy.onclick=async e=>{
      if(!navigator.clipboard?.writeText)return;
      e.preventDefault();
      const url=copy.href;
      try{await navigator.clipboard.writeText(url);if(copy.href===url)copy.textContent='Link copied';}catch{location.assign(url)}
    };
    if(params.get('lines')==='off')$('#ra-lines').checked=false;
    map.classList.toggle('no-lines',!$('#ra-lines').checked);
    ready=true;showTool(false);
    selectView(params.get('view')||(tool==='overview'&&![...params].length?kept():null),params);
    let small=map.clientWidth<450;
    new ResizeObserver(()=>{if(map.clientWidth&&small!==(map.clientWidth<450)){small=!small;render()}}).observe(map);
    if(location.hash)showTool(true);
  }
  Promise.all([
    fetch('/assets/site-20261129/atlas-20261212.json').then(r=>r.json()),
    R.load().catch(()=>null)
  ]).then(([rows,file])=>init(rows,file)).catch(()=>{
    map.textContent='The neighborhood layer is unavailable. The findings below remain available.';
    document.querySelectorAll('.ra-controls,.ra-rank,#ra-table,[data-pick],#ra-custom').forEach(n=>n.hidden=true);
  });
})();
(function(){
  const fmt=n=>Number.isFinite(n)?n.toLocaleString('en-US'):'—';
  function date(s){
    if(!s||!Number.isFinite(Date.parse(s)))return 'date unavailable';
    // Calendar dates already describe the local day. Only convert timestamps.
    const timeZone=/^\d{4}-\d{2}-\d{2}$/.test(s)?'UTC':'America/New_York';
    const p=new Intl.DateTimeFormat('en-US',{timeZone,month:'numeric',day:'numeric',year:'numeric'}).formatToParts(new Date(s)),get=k=>p.find(x=>x.type===k).value;
    return ['Jan.','Feb.','March','April','May','June','July','Aug.','Sept.','Oct.','Nov.','Dec.'][get('month')-1]+' '+get('day')+', '+get('year');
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
      <div class="ra-value-intro"><p class="ra-tag">Fort Lauderdale, all permit records on file</p>
        <h3>Property values associated with permit applications</h3>
        <p><strong class="ra-selected-count">${fmt(rows[selected].n)}</strong> of ${fmt(total)} records fall in this range.</p>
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
  let latest;
  window.fsResearch=args=>{latest=args;draw(args);};
  document.addEventListener('fs-research-file',()=>{if(latest)draw(latest);});
  const draw=({stats:s,ptypes,values,contractors,applicationDays:days,applicationWindowStamp,available,applicationTotal,updated,mappedStamp,nextMeeting,meetingStamp,verifiedCalendarEmpty,emptyMessage})=>{
    const root=document.querySelector('#graphic-desk');
    // The daily file can arrive after the first drawing. Keep a keyboard reader's place when it does.
    const held=root.contains(document.activeElement)?document.activeElement.dataset.band:undefined;
    const peak=Math.max(1,...days.map(x=>x.value));
    const active=days.filter(x=>x.value>0).sort((a,b)=>b.value-a.value)[0];
    // A day the collector hasn't finished is marked, never drawn as an empty one.
    const through=window.fsResearchThrough||'',late=x=>!!through&&x.date>through,waiting=available&&days.some(late);
    const chart=available?days.map(x=>`<div class="research-day${x===active?' ra-peak':''}${late(x)?' ra-late':''}" style="--n:${x.value*100/peak}%" title="${esc(x.label)}: ${fmt(x.value)} filings${late(x)?' so far':''}"><b>${late(x)?'not yet':fmt(x.value)}</b><i style="height:${x.value*100/peak}%"></i><span>${esc(x.label.replace('-','/'))}</span></div>`).join(''):'We couldn’t check the source. Please try again later.';
    const count=available?fmt(applicationTotal):'Unavailable';
    const coverage=s.permits_total>0&&Number.isSafeInteger(s.p_parcel)&&s.p_parcel>=0&&s.p_parcel<=s.permits_total?Math.round(100*s.p_parcel/s.permits_total)+'%':'—';
    const sum=Number.isSafeInteger(s.permits_total)?s.permits_total:null;
    root.innerHTML=`<div class="ra-title" id="today"><div><p class="ra-tag">Fort Lauderdale, last 14 days</p><h2>Filings by day</h2></div><span>${esc(applicationWindowStamp)}</span></div>
    <article id="application-pulse">
      <h3>${available?`<span id="data-room-application-count" data-application-total>${count}</span> <span data-application-unit>filings in the city’s permit system</span>`:'Application count unavailable'}</h3>
      ${available?active?`<p>${fmt(active.value)} on ${esc(active.label.replace('-','/'))}, the busiest day shown.</p>`:'<p>No filings came back for these dates. Check coverage before drawing conclusions.</p>':'<p><span data-application-unit>Source check needed</span> · <span id="data-room-application-count">Unavailable</span></p>'}
      <div class="graphic-pulse ra-pulse" data-application-chart role="group" aria-label="${available?'Filings by date, month and day':'Application data unavailable'}">${chart}</div></article>
    <section id="property" aria-label="Full permit index">
      <article id="value-universe">${valueChart(values)}</article>
      <div class="ra-charts">
        <article id="trades-pulse"><h3>Most common filings</h3>${filingTypes(ptypes)}</article>
        <article id="operator-board"><h3>Contractors named most often</h3>${companies(contractors)}</article>
      </div>
    </section>
    <p class="ra-credit" data-snapshot-date>${updated?'All permit records on file, updated '+date(updated)+'.':'Indexed totals are temporarily unavailable.'} <span data-record-total>${fmt(sum)}</span> permit records in all. <span data-parcel-coverage>${coverage}</span> of permits linked to parcels.</p>
    <div id="watch"><article id="meetings-watch"><div class="graphic-card__brand"><time>${esc(meetingStamp)}</time></div>
      <h3 class="graphic-card__dek">${esc(nextMeeting?nextMeeting.title:verifiedCalendarEmpty?emptyMessage:'Official calendar data is unavailable.')}</h3>
      <a href="/meetings/">See public meetings</a></article></div>`;
    wireValues(root,values);
    if(held!==undefined)root.querySelector(`[data-band="${held}"]`)?.focus({preventScroll:true});
    const stamp=document.querySelector('#data-room-map-window');
    if(stamp)stamp.textContent=mappedStamp;
    if(initial){
      initial=false;
      const target=document.getElementById(location.hash.slice(1));
      // The menu's own addresses open at the top of their tool. Only deeper links land on one chart.
      const tab=[...document.querySelectorAll('.ra-nav a')].some(a=>a.hash===location.hash);
      if(!tab&&target&&root.contains(target)&&target.offsetParent)target.scrollIntoView();
    }
  };
})();
