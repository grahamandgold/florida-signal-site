(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const rad=Math.PI/180, earth=3958.76;
  let records=[], center=null, request=0, checkedAt=0, expiry;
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
    shape(svg,'circle',{r:100,fill:'#e5f3f2',stroke:'#569690','stroke-width':.6});
    shape(svg,'circle',{r:50,fill:'none',stroke:'#569690','stroke-width':.5,'stroke-dasharray':'2 2'});
    shape(svg,'path',{d:'M-6 0H6M0 -6V6',stroke:'#b44217','stroke-width':2});
    shape(svg,'text',{x:0,y:-104,'text-anchor':'middle','font-size':8,fill:'#0b2135'},'N');
    const points=new Map();
    rows.forEach(({r},i)=>{
      const x=100*earth*rad*(r.lon-center.lon)*Math.cos(center.lat*rad)/radius;
      const y=-100*earth*rad*(r.lat-center.lat)/radius;
      const key=rows.length>150 ? Math.round(x/10)+','+Math.round(y/10) : r.lat+','+r.lon;
      if(!points.has(key))points.set(key,{x,y,indices:[]});
      points.get(key).indices.push(i);
    });
    points.forEach(({x,y,indices})=>{
      const i=indices[0],multi=indices.length>1;
      const label=multi?indices.length+' filings near point '+(i+1)+' · go to first filing':'Go to filing '+(i+1);
      const g=shape(svg,'g',{transform:'translate('+x+' '+y+')',tabindex:0,role:'button','aria-label':label});
      shape(g,'title',{},label);
      shape(g,'circle',{r:6,fill:multi?'#006861':'#0b2135',stroke:'white','stroke-width':0.6});
      shape(g,'text',{y:2,'text-anchor':'middle',fill:'white','font-size':6},multi?'×'+indices.length:String(i+1));
      const focus=()=>{$('list').children[i]?.focus();};
      g.addEventListener('click',focus);
      g.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();focus();}});
    });
  }
  function draw(){
    if(!center)return;
    if(Date.now()-checkedAt>=30*60*1000){expire();return;}
    const radius=Number(document.querySelector('input[name=radius]:checked').value);
    const rows=records.map(r=>({r,d:distance(center,r)})).filter(row=>row.d<=radius).sort((a,b)=>a.d-b.d);
    $('results').hidden=false;
    $('origin').textContent=center.name;
    $('count').textContent=rows.length===0?'No mapped filings here':rows.length+(rows.length===1?' filing':' filings')+' within '+radius+' mi';
    $('list').replaceChildren();
    for(const [i,{r,d}] of rows.entries()){
      const li=document.createElement('li');li.tabIndex=-1;
      const detail=text('div','');
      const link=text('a',r.permit_number+' ↗');
      link.href='/fort-lauderdale/neighborhoods/?permit='+encodeURIComponent(r.permit_number);
      detail.append(text('b',r.address||'Address unavailable'),text('small',r.permit_type+' · '+r.applied_date),link);
      li.append(text('span',String(i+1)),detail,text('strong',d<0.005?'< 0.01 mi':d.toFixed(2)+' mi'));
      $('list').append(li);
    }
    if(!rows.length)$('list').append(text('p','Try a wider radius or a different address. The index excludes filings without coordinates.'));
    $('switch').hidden=!rows.length;
    if(!rows.length){$('map').hidden=true;$('switch').textContent='Show map';}
    map(rows,radius);
  }
  function reset(){
    request++; center=null;
    $('matches').replaceChildren();$('address').value='';
    $('origin').textContent=$('count').textContent='';
    $('results').hidden=$('map').hidden=true;
    $('map').querySelector('svg').replaceChildren();$('list').replaceChildren();
    $('switch').textContent='Show map';msg('Choose a recent filing or use GPS. Your location stays on this device.');
  }
  function expire(){
    reset();$('controls').hidden=true;
    $('coverage').textContent='This check has expired and your stop was cleared. ';
    const refresh=text('button','Refresh filings');
    refresh.onclick=()=>{refresh.disabled=true;start();};
    $('coverage').append(refresh);
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden && center)reset();
    if(!document.hidden && checkedAt && Date.now()-checkedAt>=30*60*1000)expire();
  });
  $('reset').onclick=()=>{reset();$('address').focus();};
  $('switch').onclick=()=>{
    $('map').hidden=!$('map').hidden;
    $('switch').textContent=$('map').hidden?'Show map':'Hide map';
  };
  document.querySelectorAll('input[name=radius]').forEach(el=>el.onchange=draw);
  window.addEventListener('pagehide',reset);
  $('address').oninput=()=>{
    const val=$('address').value;
    reset();$('address').value=val;
    const q=plain(val);if(q.length<2)return;
    const seen=new Set();
    for(const r of records){
      if(!plain(r.address||'').includes(q)&&!plain(r.permit_number).includes(q))continue;
      const key=r.lat+','+r.lon+' '+r.address;
      if(seen.has(key))continue;
      seen.add(key);
      const button=text('button',(r.address||'Address unavailable')+' · '+r.permit_number);
      button.type='button';
      button.onclick=()=>{
        reset();center={lat:r.lat,lon:r.lon,name:r.address||r.permit_number};
        $('address').value=center.name;msg('Distance starts at the selected filing. Multiple records can share its location.');
        draw();$('reset').focus({preventScroll:true});
      };
      $('matches').append(button);
      if(seen.size===5)break;
    }
    msg(seen.size?'Choose a starting point. Showing up to five matches.':'No match in this week’s mapped filings. Try a street name or use GPS.');
  };
  $('gps').onclick=()=>{
    reset();
    const id=request;
    const fail=()=>{if(id===request)msg('Location unavailable. Choose a recent filing by address instead.');};
    if(!navigator.geolocation||!window.isSecureContext)return fail();
    msg('Checking your location once…');
    navigator.geolocation.getCurrentPosition(({coords:c})=>{
      if(id!==request)return;
      if(!Number.isFinite(c.accuracy)||c.accuracy>200)return msg('Location is too imprecise. Pick an address or try again outdoors.');
      if(!(c.latitude>=25.9&&c.latitude<=26.36&&c.longitude>=-80.36&&c.longitude<=-80.04))
        return msg('You appear to be outside our coverage. Pick a Fort Lauderdale filing instead.');
      center={lat:c.latitude,lon:c.longitude,name:'Your stop'};
      msg('Approximate GPS accuracy ±'+Math.ceil(c.accuracy)+' m. Clear the stop when you’re done.');
      draw();
    },fail,{enableHighAccuracy:true,timeout:12000,maximumAge:0});
  };
  async function start(){
    clearTimeout(expiry);checkedAt=0;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),18000);
    try {
      const response=await fetch('https://api.thefloridasignal.com/api/data-health',{
        signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
      if(!response.ok)throw Error('No feed status');
      const health=await response.json();
      const reference=new Date(health.generated_at);
      const age=Date.now()-reference.getTime();
      if(!(age>=-300000&&age<3600000))throw Error('Expired check');
      const data=await window.FloridaSignalClient.fieldRecords(fetch,reference,controller.signal);
      const permits=health.sources.find(x=>x.id==='permits');
      if(permits.status!=='current'||
         health.sources.find(x=>x.id==='supabase-sync').status!=='current'||
         !/^\d{4}-\d\d-\d\d$/.test(permits.event_through)||permits.event_through<data.rows[0].applied_date||
         permits.event_through>data.day)throw Error('Feed check failed');
      records=data.rows;checkedAt=Date.now();expiry=setTimeout(expire,30*60*1000);
      $('coverage').textContent=records.length.toLocaleString('en-US')+' mapped filings · '+data.start+' to '+data.day+
        '. Latest mapped application '+records[0].applied_date+'. Checked '+new Date().toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'})+' ET.';
      $('controls').hidden=false;
    }catch{
      $('coverage').textContent='We couldn’t verify this week’s map. Try again later or use the records search below.';
    }finally{clearTimeout(timer);}
  }
  start();
})();
