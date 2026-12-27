(function(){
  'use strict';
  const $=id=>document.getElementById('ra-'+id);
  const {parse,matching,query,find,lotAt,label:addr}=window.FloridaSignalAddress,Property=window.FloridaSignalProperty;
  const message=(el,text)=>{el.textContent=text};
  if(!window.L){
    $('aerial').textContent='The map service is unavailable. Use county records for property details.';
    $('search').hidden=$('bases').hidden=true;
    $('info')?.setAttribute('hidden','');document.querySelector('.ra-info').hidden=true;return;
  }
  const map=L.map($('aerial'),{scrollWheelZoom:false,zoomControl:false,minZoom:11,maxZoom:20,attributionControl:true}).setView([26.098584,-80.183203],18);
  L.control.zoom({position:'bottomright'}).addTo(map);
  const air=L.tileLayer('https://tiles.arcgis.com/tiles/JMAJrTsHNLrSsWf5/arcgis/rest/services/2025_Aerials/MapServer/tile/{z}/{y}/{x}',{attribution:'Broward County · BCPA 2025',maxZoom:20});
  const roads=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',maxNativeZoom:19,maxZoom:20});
  const names=window.FloridaSignalRoads?.attach(map,{kinds:z=>!map.hasLayer(air)||z<13?-1:z<15?1:2,avoid:'.fs-area-labels span,.leaflet-control-zoom,.ra-lot,#ra-fit',clear:[[0,0,190,62]]});
  function base(layer){
    for(const b of $('bases').children)b.setAttribute('aria-pressed',String(b.dataset.base===layer));
    if(layer==='air'){roads.remove();air.addTo(map)}else{air.remove();roads.addTo(map)}
    // The street map prints its own names. The aerial gets them from this site.
    names?.draw();
  }
  let loaded=0;
  // Wait a beat: the map is still finishing its own tile step when "load" fires.
  air.on('tileload',()=>loaded++).on('loading',()=>loaded=0).on('load',()=>setTimeout(()=>{
    if(!loaded&&map.hasLayer(air)){base('roads');message($('hits'),'Aerial coverage unavailable here. Showing streets.')}
  }));
  $('bases').onclick=e=>{if(e.target.dataset.base)base(e.target.dataset.base)};
  const polygons=L.layerGroup().addTo(map);
  let bounds, boundaries,wide=false;
  function resetZoom(){
    if(!bounds)return;
    if(wide)map.setView(bounds.getCenter(),13,{animate:false});
    else map.fitBounds(bounds,{padding:[56,56],maxZoom:19,animate:false});
    $('fit').textContent=wide?'Zoom to lot':'Zoom out';
    // Neighborhood lines help from a distance and only get in the way up close.
    if(boundaries){if(wide)boundaries.addTo(map);else boundaries.remove();}
  }
  $('fit').onclick=()=>{wide=!wide;resetZoom()};
  fetch('/assets/site-20261129/ftl-neighborhoods.geojson').then(r=>r.json()).then(data=>{
    boundaries=L.geoJSON(data,{
      style:{color:'#47fff1',weight:3,dashArray:'9 5',fill:false,className:'ra-outline'},
      onEachFeature:(feature,layer)=>{
        const name=document.createElement('span');
        name.textContent=feature.properties.OFFICIALNAME+', Fort Lauderdale';
        layer.bindTooltip(name,{sticky:true});
      }
    });
    window.fsLabelNeighborhoods(map,boundaries);
    if(wide)boundaries.addTo(map);
  }).catch(()=>{/* The lot still shows without neighborhood lines. */});

  const sample=fetch('/assets/site-20261129/broward-sample.json').then(r=>r.json()).catch(()=>null);
  let revision=0,point=null;
  const stories=JSON.parse($('related').dataset.stories||'{}');
  $('link').onclick=async e=>{
    if(!navigator.clipboard?.writeText)return;
    e.preventDefault();
    try{await navigator.clipboard.writeText($('link').href);$('link').textContent='Link copied';}catch{location.assign($('link').href)}
  };
  function btn(label,fn){
    const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b;
  }
  const what={planning:()=>'Planning request',permits:r=>String(r[5]||'').replace(/^Walk-Thru\s*-\s*/i,'')||'Permit application',faa:r=>'FAA height case'+(r[5]?', '+String(r[5]).toLowerCase():'')};
  const day=text=>{const d=new Date(text+'T12:00:00Z');return Number.isNaN(+d)?'':['Jan.','Feb.','March','April','May','June','July','Aug.','Sept.','Oct.','Nov.','Dec.'][d.getUTCMonth()]+' '+d.getUTCDate()};
  // The list appears only when something is on file nearby. An empty one would read as "nothing was filed."
  async function nearby(){
    const box=$('nearby'),data=await sample,at=point;
    if(!data||!at){$('around').hidden=true;return}
    const all=[];
    for(const kind of Object.keys(what))for(const r of data[kind]){
      const miles=at.distanceTo([r[2],r[3]])/1609.344;
      if(miles<=1)all.push({kind,miles,r});
    }
    $('around').hidden=!all.length;
    const hits=all.filter(h=>h.miles<=+$('radius').value).sort((a,b)=>a.miles-b.miles);
    box.replaceChildren();
    const count=document.createElement('p');
    count.textContent=hits.length?`${hits.length} found`:'None this close.';
    box.append(count);
    for(const {kind,r,miles} of hits){
      const link=document.createElement('a'),work=document.createElement('b'),where=document.createElement('span'),far=document.createElement('small');
      link.href=kind==='planning'?r[6]:kind==='permits'?'/fort-lauderdale/neighborhoods/?permit='+encodeURIComponent(r[0]):'https://oeaaa.faa.gov/oe3a/main/#/search/records';
      work.textContent=what[kind](r);where.textContent=kind==='faa'?r[4]:Property.pretty(r[4]);far.textContent=[day(r[1]),miles<.05?'here':miles.toFixed(1)+' mi'].filter(Boolean).join(', ');
      link.title=r[0];link.append(work,where,far);box.append(link);
    }
  }
  // Facts arrive a moment after the outline. Either source can be down without hiding the other.
  async function facts(id,address,token){
    const list=$('facts'),status=$('status');
    list.hidden=$('history').hidden=true;list.replaceChildren();$('sales').replaceChildren();
    message(status,'Getting the property record…');
    let d;
    try{d=await Property.lookup(id,address)}catch{if(token===revision)message(status,'The property record isn’t answering right now. The county record has the details.');return}
    if(token!==revision)return;
    if(d.where)message($('where'),d.where);
    message(status,d.about||(d.partial?'Some details aren’t available right now.':''));
    for(const [name,value,extra] of d.facts){
      const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=name;dd.textContent=value;
      if(extra){const s=document.createElement('small');s.textContent=extra;dd.append(s)}
      row.append(dt,dd);list.append(row);
    }
    list.hidden=!d.facts.length;
    if(d.sales.length>1){
      for(const sale of d.sales){const li=document.createElement('li'),b=document.createElement('b');b.textContent=Property.when(sale);li.append(b,Property.money(sale.price));$('sales').append(li)}
      $('history').hidden=false;
    }
    const place=(address?Property.pretty(address)+', ':'')+(d.where||'Broward County, FL');
    $('street').href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(address?place:point.lat+','+point.lng);
  }
  $('radius').onchange=nearby;
  async function select(id,isExample=false,known='',typed=''){
    if(!/^[A-Z0-9]{12}$/.test(id))return;
    const token=++revision;
    const box=$('hits');
    message(box,isExample?'':'Finding the lot…');
    try{
      const rows=isExample?(await (await fetch('/assets/site-20261129/riverland-parcel.json')).json()).features:await query(`FOLIO='${id}'`);
      if(token!==revision)return;
      const match=rows.filter(f=>f.properties.FOLIO===id&&['MultiPolygon','Polygon'].includes(f.geometry?.type));
      if(!match.length)throw Error();
      const outline=L.geoJSON(match,{style:{color:'#ffe495',fillColor:'#ffbd42',weight:3,fillOpacity:0.12},interactive:false});
      const nextBounds=outline.getBounds();
      if(!nextBounds.isValid())throw Error();
      bounds=nextBounds;
      polygons.clearLayers();
      L.geoJSON(match,{style:{color:'#071526',weight:6,fill:false},interactive:false}).addTo(polygons);
      outline.addTo(polygons);
      point=bounds.getCenter();delete document.querySelector('.ra-info').dataset.empty;
      const p=match[0].properties,address=addr(p)||known;
      $('place').textContent=address?Property.pretty(address):'Folio '+id;
      message($('where'),'Broward County, FL');
      // The address, not the middle of the lot: Street View's closest camera can be on the road behind it.
      $('street').hidden=false;
      $('street').href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(address?Property.pretty(address)+', Broward County, FL':point.lat+','+point.lng);
      $('appraiser').href='https://bcpa.net/RecInfo.asp?URL_Folio='+id;
      const street=addr(p)||known,city=point.lat>26.07&&point.lat<26.22&&boundaries&&boundaries.getBounds().contains(point);
      $('permits').hidden=!street||!city;
      $('permits').href='/search/?q='+encodeURIComponent(street);
      $('brief').href='/site-brief/'+(street?'?address='+encodeURIComponent(street):'')+'#request';
      $('link').href='/research/?parcel='+id+'#parcel';$('link').textContent='Copy link';
      if(!isExample||new URLSearchParams(location.search).has('parcel')){const u=new URL(location.href);u.search='?parcel='+id;u.hash='parcel';history.replaceState(null,'',u);}
      const story=stories[id];
      $('related').hidden=!story;
      if(story){const a=document.createElement('a');a.href=story[0];a.textContent='Our story: '+story[1];$('related').replaceChildren(a);}
      if(isExample){
        const other=rows.filter(f=>f.properties.FOLIO==='504217100140');
        const south=L.geoJSON(other,{style:{color:'#6affed',fillColor:'#34e7d8',weight:3,fillOpacity:.16},interactive:false});
        south.addTo(polygons);
        bounds.extend(south.getBounds());
        for(const [layer,number] of [[outline,'1769'],[south,'1841']])layer.bindTooltip(number,{permanent:true,direction:'center',className:'ra-lot'}).openTooltip();
      }
      wide=false;resetZoom();
      message(box,'');box.removeAttribute('data-near');
      // Someone who asked for one address and got its neighbor should never have to guess.
      $('approx').hidden=!typed;
      $('approx').textContent=typed?'Nearest match, not exact. The county’s map has no lot at '+typed+'.':'';
      nearby();facts(id,address,token);
      if(!isExample||new URLSearchParams(location.search).has('parcel'))document.dispatchEvent(new CustomEvent('fs:property',{detail:{folio:id,name:address?Property.pretty(address):'Folio '+id}}));
    }catch{
      if(token!==revision)return;
      if(!point){
        $('status').textContent='The county’s lot map isn’t answering.';
        $('place').textContent='Broward County';
        $('street').hidden=true;
        $('appraiser').href='https://bcpa.net/';
      }
      message(box,'No verified outline returned. '+(point?'The previous property is still shown. ':'')+'Try another folio or check county records.');
    }
  }
  // Arriving with an address that has no exact match: an empty map beats someone else's lot.
  function clear(say=''){$('place').textContent='Broward County';message($('where'),'');message($('status'),say);$('street').hidden=true;$('approx').hidden=true;$('around').hidden=true;document.querySelector('.ra-info').dataset.empty='';map.setView([26.14,-80.23],11,{animate:false});}
  $('search').onsubmit=async e=>{
    e.preventDefault();
    const box=$('hits'),input=parse($('search').querySelector('input').value);
    const token=++revision;
    box.removeAttribute('data-near');
    if(!input){message(box,'Enter a house number and street, such as 6000 N Federal Hwy, or a 12-character Broward folio.');return}
    if(input.folio){select(input.folio);return}
    message(box,'Finding matching addresses…');
    try{
      const rows=await query(input.where,false);
      if(token!==revision)return;
      const choices=new Map();
      for(const p of matching(rows.map(f=>f.properties),input))if(/^[A-Z0-9]{12}$/.test(p.FOLIO))choices.set(p.FOLIO,p);
      if(!choices.size){
        const others=await find($('search').querySelector('input').value);
        if(token!==revision)return;
        if(!others.length){if(!point)clear('Try another address.');message(box,'No Broward address matched “'+$('search').querySelector('input').value.trim()+'.” Check the number and street, or enter the county folio.');return}
        const near=others[0].nearest,typed=near?$('search').querySelector('input').value.trim():'';
        box.textContent=near?'No exact match for '+typed+'. The nearest address on file is':'Choose a property';
        box.toggleAttribute('data-near',!!near);
        if(near&&!point)clear('Choose the match above, or try another address.');
        const open=async o=>{try{select(o.folio||await lotAt(o),false,o.address,typed)}catch{message(box,'The county has no lot outline for that building.')}};
        if(others.length===1&&!others[0].nearest){open(others[0]);return}
        for(const o of others)box.append(btn([Property.pretty(o.address),o.zip].filter(Boolean).join(', '),()=>open(o)));
        return;
      }
      if(choices.size===1){select([...choices.keys()][0]);return}
      box.textContent=choices.size===12?'First matches':'Which one?';
      const shown=[...choices.values()].map(p=>addr(p)+String(p.SITUS_ZIP_CODE||'').slice(0,5));
      // Two lots can share an address. Only then does the folio number help tell them apart.
      for(const [folio,p] of choices){const zip=String(p.SITUS_ZIP_CODE||'').slice(0,5),twin=shown.filter(s=>s===addr(p)+zip).length>1;box.append(btn([Property.pretty(addr(p)),zip,twin&&'folio '+folio].filter(Boolean).join(', '),()=>select(folio)))}
    }catch{if(token===revision)message(box,'County address search is unavailable. Try a verified folio.')}
  };

  new IntersectionObserver(([e],obs)=>{
    if(!e.isIntersecting)return;
    obs.disconnect();map.invalidateSize();base('air');
    const params=new URLSearchParams(location.search),asked=params.get('parcel')||'504217100130',typed=(params.get('address')||'').slice(0,120).trim();
    if(revision)return;
    // An address from the homepage runs the same search a reader would.
    if(typed&&!params.get('parcel')){clear();$('search').querySelector('input').value=typed;$('search').requestSubmit();return}
    select(asked,asked==='504217100130');

  },{rootMargin:'420px'}).observe($('aerial'));
})();
