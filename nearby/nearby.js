(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const rad=Math.PI/180, earth=3958.76;
  const {load,areas,colors,title,dayLabel}=window.NearbySources;
  const reports=Array.from($('nb-reporting').content.querySelectorAll('a'));
  // Only the reviewed view key travels in the fragment. No address or GPS in the URL.
  const views=JSON.parse($('nb-reporting').dataset.views||'{}');
  const viewKey=location.hash.match(/^#view-([a-z0-9-]+)$/)?.[1];
  let pendingView=viewKey && Object.hasOwn(views,viewKey) ? views[viewKey] : null;
  let context=null,filter='',issues=[],records=[], center=null, request=0, checkedAt=0, expiry;
  const text=(tag,s)=>{const node=document.createElement(tag);node.textContent=s;return node;};
  const plain=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
  const msg=s=>{$('message').textContent=s;};
  function distance(p,r){
    const a=(r.lat-p.lat)*rad,b=(r.lon-p.lon)*rad;
    const q=Math.sin(a/2)**2+Math.cos(r.lat*rad)*Math.cos(p.lat*rad)*Math.sin(b/2)**2;
    return 2*earth*Math.asin(Math.sqrt(Math.min(1,q)));
  }
  function map(rows,radius){
    const svg=$('map').querySelector('svg');
    svg.replaceChildren();
    const shape=(parent,tag,attrs,label)=>{
      const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [key,val] of Object.entries(attrs))node.setAttribute(key,val);
      if(label)node.textContent=label;
      parent.append(node);return node;
    };
    // Same fixed TIGER/Line image and projection as the neighborhood atlas.
    // The crop is local. Do not request tiles or external geocoding here.
    const merc=lat=>Math.asinh(Math.tan(lat*rad))/rad;
    const px=100*earth*rad*Math.cos(center.lat*rad)/radius;
    const x=(center.lon+80.5)*px,y=(merc(26.36)-merc(center.lat))*px;
    const base=$('nb-base');
    base.hidden=x<0||x>px*.52||y<0||y>px*(merc(26.36)-merc(25.92));
    base.style.width=(px*.52/2.3)+'%';
    base.style.height=(px*(merc(26.36)-merc(25.92))/2.3)+'%';
    base.style.left=(50-x/2.3)+'%';base.style.top=(50-y/2.3)+'%';
    const neighborhoods=areas(center,context).map(a=>[a.name,a.city].filter(Boolean).join(', '));
    $('map-key').textContent=[...neighborhoods,center.name,radius+' mi'].join(' · ');
    shape(svg,'circle',{r:100,fill:'#0c2e4655',stroke:'#8cffe7','stroke-width':.8});
    shape(svg,'circle',{r:50,fill:'none',stroke:'#569690','stroke-width':.5,'stroke-dasharray':'2 2'});
    shape(svg,'path',{d:'M-6 0H6M0 -6V6',stroke:'#ffce85','stroke-width':2});
    shape(svg,'text',{x:0,y:-104,'text-anchor':'middle','font-size':8,fill:'#e7f2ff'},'N');
    const points=[];
    rows.forEach(({r},i)=>{
      const x=100*earth*rad*(r.lon-center.lon)*Math.cos(center.lat*rad)/radius;
      const y=-100*earth*rad*(r.lat-center.lat)/radius;
      const close=points.find(point=>Math.hypot(point.x-x,point.y-y)<18);
      if(close)close.indices.push(i);
      else points.push({x,y,indices:[i]});
    });
    points.forEach(({x,y,indices})=>{
      const i=indices[0],multi=indices.length>1;
      const label=multi?indices.length+' records near point '+(i+1)+' · go to first record':'Go to record '+(i+1);
      const g=shape(svg,'g',{transform:'translate('+x+' '+y+')',tabindex:0,role:'button','aria-label':label});
      shape(g,'title',{},label);
      shape(g,'circle',{r:8.5,fill:multi?'#69e8db':colors[rows[i].r.kind],stroke:'#061729','stroke-width':0.6});
      shape(g,'text',{y:2,'text-anchor':'middle',fill:'#061729','font-weight':750,'font-size':indices.length>9||i>=99?7:8},multi?'×'+indices.length:String(i+1));
      const focus=()=>{
        const item=$('list').children[i];
        item?.focus({preventScroll:true});
        item?.scrollIntoView({block:'center'});
      };
      g.addEventListener('click',focus);
      g.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();focus();}});
    });
  }
  const link=(label,url)=>{
    const a=text('a',label);a.href=url;a.rel='noreferrer';return a;
  };
  const action=(label,fn)=>{
    const b=text('button',label);b.type='button';b.onclick=fn;return b;
  };
  const heading=s=>{const el=text('p',s);el.className='eyebrow';return el;};
  const label=r=>r.address||r.place||r.id;
  const kindOf=r=>({Plan:'planning_request',Permit:'permit',Deed:'recorded_document',Easement:'recorded_document'})[r.kind];
  const reportFor=r=>reports.find(a=>a.dataset.kind===kindOf(r)&&a.dataset.record===r.id);
  function updatePanel(){
    $('context').hidden=['map','area','example'].every(id=>$(id).hidden);
    $('switch').textContent=$('map').hidden?'Show map':'Hide map';
    $('switch').setAttribute('aria-expanded',String(!$('map').hidden));
  }
  function example(){
    const box=$('example'); box.replaceChildren();box.hidden=true;
    const plan=records.find(r=>r.id==='UDP-PDMR-26182'&&r.folio==='504217100130');
    const deed=records.find(r=>r.id==='121188942'&&r.linked===plan?.id&&r.folio===plan?.folio);
    if(!plan||!deed)return;
    box.hidden=false;
    const image=new Image(254,188);
    image.src='/assets/site-20261129/two-lots.svg';
    image.alt='Two adjoining lots on SW 29th Avenue. The deed covered 1769, shown in teal.';
    const figure=text('figure','');
    figure.append(image,text('span','1769'),text('span','1841'),text('span','SW 29th Ave'));
    const facts=text('div','');
    facts.append(heading('Follow one property'),text('h2','A deed, then a plan'),
      text('p',dayLabel(deed.day)+' · Deed recorded'),text('p',dayLabel(plan.day)+' · Planning request'));
    const button=action('Explore 1769 SW 29th Ave →',()=>choose(plan));
    box.append(figure,facts,button);
    const story=reportFor(plan);
    if(story)box.append(story.cloneNode(true));
  }
  function neighborhood(){
    const box=$('area');box.replaceChildren();box.hidden=true;
    for(const area of areas(center,context)){
      box.hidden=false;
      const stats=text('dl','');
      for(const [count,metric] of [[area.s,'Home transfers'],[area.plans,'Parcels with plans'],[area.demo,'Demolition sites']]){
        const row=text('div','');row.append(text('dt',metric),text('dd',count.toLocaleString('en-US')));stats.append(row);
      }
      box.append(heading('Neighborhood at this point'),text('h2',[area.name,area.city].filter(Boolean).join(', ')),stats,
        text('p','Across the neighborhood in 2026. Transfers of $100K+ from Sept. 14 to Dec. 8, planning from June 16 to Dec. 11 and demolition applications from Sept. 14 to Dec. 12.'),
        link('Compare neighborhoods →','/research/?area='+encodeURIComponent(area.name)+'&layer=s#neighborhoods'));
    }
  }
  function reporting(rows){
    const box=$('connections');box.replaceChildren();box.hidden=true;
    const shown=new Set();
    for(const {r} of rows){
      const story=reportFor(r);
      if(!story||shown.has(story.href))continue;
      if(!shown.size)box.append(heading('Reporting tied to these records'));
      box.hidden=false;
      box.append(story.cloneNode(true));shown.add(story.href);
    }
  }
  function record({r,d},index){
    const li=document.createElement('li');li.tabIndex=-1;
    li.style.setProperty('--kind',colors[r.kind]);
    const detail=text('div',''),tag=text('small',({Plan:'Planning request',Deed:'Recorded deed',Easement:'Recorded easement',Permit:'Permit filing',FAA:'FAA case'})[r.kind]+' · '+dayLabel(r.day));
    if(r.archive||r.kind==='Plan')tag.append(' · Selected record');
    detail.append(tag,text('b',label(r)));
    if(r.description)detail.append(text('p',r.description));
    const refs=text('div','');refs.className='nb-links';
    const source=link(r.source+' ↗',r.url);
    source.prepend(text('code',r.id),' · ');refs.append(source);
    if(r.folio){
      const card=link('Parcel ↗','https://bcpa.net/RecInfo.asp?URL_Folio='+encodeURIComponent(r.folio));
      card.prepend(text('code',r.folio),' · ');refs.append(card);
    }
    detail.append(refs);
    if(r.linked){
      const note=text('p','Linked mortgage ');
      note.append(text('code',r.mortgage),' · Later request on the same parcel ',text('code',r.linked));
      detail.append(note);
    }
    li.append(text('span',String(index+1)),detail,text('strong',d<0.005?'< 0.01 mi':d.toFixed(2)+' mi'));
    return li;
  }
  function draw(){
    if(!center)return;
    if(Date.now()-checkedAt>=30*60*1000){expire();return;}
    const radius=Number(document.querySelector('input[name=radius]:checked').value);
    const all=records.map(r=>({r,d:distance(center,r)})).filter(row=>row.d<=radius)
      .sort((a,b)=>a.d-b.d||b.r.day.localeCompare(a.r.day)||a.r.id.localeCompare(b.r.id));
    const kinds=Object.keys(title).filter(k=>all.some(({r})=>r.kind===k));
    if(!kinds.includes(filter))filter='';
    const rows=filter?all.filter(x=>x.r.kind===filter):all;
    $('results').hidden=false;
    $('origin').textContent=center.name;
    $('count').textContent=rows.length===0?'No matches in the available records':rows.length+(rows.length===1?' record':' records')+' within '+radius+' mi';
    const filters=$('filters');filters.replaceChildren();filters.hidden=kinds.length<2;
    for(const k of ['',...kinds]){
      const n=k?all.filter(x=>x.r.kind===k).length:all.length;
      const button=action((k?title[k]:'All')+' '+n,()=>{filter=k;draw();filters.querySelector('[aria-pressed=true]').focus({preventScroll:true});});
      if(k)button.style.setProperty('--kind',colors[k]);
      button.setAttribute('aria-pressed',String(filter===k));filters.append(button);
    }
    reporting(rows);
    $('list').replaceChildren(...rows.map(record));
    $('empty').hidden=!!rows.length;
    $('empty').textContent='Try another distance or property. Coverage varies by source.'+(issues.length?' '+issues.join(' · '):'');
    $('switch').hidden=!rows.length;
    if(!rows.length){$('map').hidden=true;$('area').hidden=!$('area').childElementCount;}
    map(rows,radius); updatePanel();
  }
  function reset(){
    request++;center=null;filter='';
    $('matches').replaceChildren();$('address').value='';
    $('origin').textContent=$('count').textContent='';
    $('results').hidden=$('map').hidden=$('area').hidden=true;
    $('map').querySelector('svg').replaceChildren();
    $('nb-base').removeAttribute('style');$('map-key').textContent='';
    for(const id of ['list','area','connections','filters'])$(id).replaceChildren();
    $('example').hidden=!checkedAt||!$('example').childElementCount;
    $('reset').disabled=true;
    updatePanel();msg('Search mapped records or use GPS. Your location stays on this device.');
  }
  function choose(r,gps=false){
    reset();center={lat:r.lat,lon:r.lon,name:gps?'Your location':label(r)};
    $('example').hidden=true;$('reset').disabled=false;
    if(!gps&&!r.story)$('address').value=center.name;
    msg(gps?'Approximate GPS accuracy ±'+Math.ceil(r.accuracy)+' m. Your location stays on this device.':
      'Distances start at the selected record. Nearby sites may be unrelated.');
    if(r.story){
      msg(r.address+'. Distances start at the center of the aerial. Nearby records may be unrelated. ');
      const back=text('a','Return to the story →');
      back.href=r.story;$('message').append(back);
    }
    neighborhood();draw();
    if(!r.story)$('count').focus({preventScroll:true});
    if(!r.story&&innerWidth<850)$('results').scrollIntoView({block:'start'});
  }
  function retry(reason){
    $('coverage').textContent=reason+' ';
    $('coverage').append(action('Refresh records',start));
  }
  function expire(){
    checkedAt=0;reset();$('controls').hidden=$('context').hidden=true;
    retry('This check has expired and your location was cleared.');
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)reset();
    else if(checkedAt && Date.now()-checkedAt>=30*60*1000)expire();
  });
  $('reset').onclick=()=>{reset();$('address').focus();};
  $('switch').onclick=()=>{
    $('map').hidden=!$('map').hidden;
    $('area').hidden=!$('map').hidden||!$('area').childElementCount;
    updatePanel();
    if(!$('map').hidden){
      $('map').scrollIntoView({block:'nearest'});
      $('map').querySelector('g')?.focus({preventScroll:true});
    }
  };
  document.querySelectorAll('input[name=radius]').forEach(el=>el.onchange=draw);
  window.addEventListener('pagehide',reset);
  const street=s=>plain(s.toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g,'$1')
    .replace(/\b(avenue|court|street|boulevard|drive|road|terrace|highway|lane|place|north|east|south|west)\b/g,
      x=>({avenue:'ave',court:'ct',street:'st',boulevard:'blvd',drive:'dr',road:'rd',terrace:'ter',highway:'hwy',lane:'ln',place:'pl',north:'n',east:'e',south:'s',west:'w'})[x]));
  $('address').oninput=()=>{
    const val=$('address').value;
    reset();$('address').value=val;$('reset').disabled=!val;
    const q=street(val);if(q.length<2)return;
    const seen=new Set();
    for(const r of records){
      if(!street(r.address||'').includes(q)&&![r.id,r.folio,r.mortgage].some(v=>v&&plain(v).includes(plain(val))))continue;
      const key=r.lat+','+r.lon+' '+r.address;
      if(seen.has(key))continue;
      seen.add(key);
      const button=action(label(r)+' · '+r.id,()=>choose(r));
      $('matches').append(button);
      if(seen.size===5)break;
    }
    msg(seen.size?'Choose a starting point. Showing up to five matches.':'No match in the mapped records. Try a street name or use GPS.');
  };
  $('address').onkeydown=e=>{
    if(e.key==='Enter'&&$('matches').childElementCount===1)$('matches').firstChild.click();
    if(e.key==='ArrowDown'){$('matches').firstChild?.focus();e.preventDefault();}
  };
  $('gps').onclick=()=>{
    reset();$('reset').disabled=false;
    const id=request;
    const fail=()=>{if(id===request)msg('Location unavailable. Try an address or record number.');};
    if(!navigator.geolocation||!window.isSecureContext)return fail();
    msg('Checking your location once…');
    navigator.geolocation.getCurrentPosition(({coords:c})=>{
      if(id!==request||document.hidden)return;
      if(!Number.isFinite(c.accuracy)||c.accuracy<0||c.accuracy>200)return msg('Location is too imprecise. Pick an address or try again outdoors.');
      if(!Number.isFinite(c.latitude)||!Number.isFinite(c.longitude)||!window.FloridaSignalV1.inBroward(c.latitude,c.longitude))
        return msg('You appear to be outside Broward. Pick a mapped record instead.');
      choose({lat:c.latitude,lon:c.longitude,accuracy:c.accuracy},true);
    },fail,{enableHighAccuracy:true,timeout:12000,maximumAge:0});
  };
  async function start(){
    clearTimeout(expiry);checkedAt=0;
    $('coverage').textContent='Checking the public records…';
    $('dates').replaceChildren();
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),18000);
    try {
      const data=await load(controller.signal);
      ({records,issues,context}=data);
      for(const note of data.notes)$('dates').append(text('li',note));
      if(!records.length)throw Error('No verified layers');
      checkedAt=Date.now();expiry=setTimeout(expire,30*60*1000);
      $('coverage').textContent=issues.length?issues.join(' · '):'Dates vary by source.';
      if(issues.some(note=>note.includes('unavailable')))$('coverage').append(' ',action('Refresh',()=>{reset();$('controls').hidden=$('context').hidden=true;start();}));
      $('controls').hidden=false;example();reset();
      if(pendingView){
        const view=pendingView;
        pendingView=null;
        choose({lat:view.lat,lon:view.lon,address:view.name,story:view.url});
        if(!$('switch').hidden){
          $('map').hidden=false;$('area').hidden=true;updatePanel();
        }
      }else if(viewKey&&!Object.hasOwn(views,viewKey)){
        msg('This story view is no longer available. Search for an address instead.');
      }
    }catch{
      $('controls').hidden=$('context').hidden=true;
      retry('We couldn’t verify the mapped records.');
    }finally{clearTimeout(timer);}
  }
  start();
})();
