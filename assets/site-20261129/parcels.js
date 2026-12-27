(function(){
  'use strict';
  const $=id=>document.getElementById('ra-'+id);
  const uri='https://services.arcgis.com/JMAJrTsHNLrSsWf5/arcgis/rest/services/PARCEL_POLY_BCPA_TAXROLL/FeatureServer/0/query';
  const attrs=['SITUS_STREET_NUMBER','SITUS_STREET_DIRECTION','SITUS_STREET_NAME','SITUS_STREET_TYPE'];
  const addr=p=>attrs.map(k=>p[k]).filter(Boolean).join(' ');
  const message=(el,text)=>{el.textContent=text};
  const query=async(where,geometry=true)=>{
    const options={where,returnGeometry:geometry,returnDistinctValues:!geometry,outFields:[...attrs,'FOLIO','SITUS_ZIP_CODE'].join(','),outSR:4326,f:'geojson',resultRecordCount:geometry?100:12};
    const res=await fetch(uri+'?'+new URLSearchParams(options),{signal:AbortSignal.timeout(11000)});
    const response=await res.json();
    if(!res.ok||!response.features||geometry&&(response.exceededTransferLimit||response.features.length>=100))throw Error('Parcel unavailable');
    return response.features;
  };
  function parse(input){
    const v=input.toUpperCase().trim().split(',')[0].replace(/\./g,'').replace(/(\d)(ST|TH|ND|RD)\b/g,'$1');
    const id=v.replace(/[-\s]/g,'');
    if(/^[0-9]{6}[A-Z0-9]{6}$/.test(id))return {folio:id};
    if(!/^\d{1,6} [A-Z0-9 -]+$/.test(v))return null;
    const [num,...tokens]=v.split(/\s+/);
    const clauses=[`SITUS_STREET_NUMBER='${num}'`];
    if(/^(N|S|E|W|SW|SE|NE|NW)$/.test(tokens[0]))clauses.push(`SITUS_STREET_DIRECTION='${tokens.shift()}'`);
    if(tokens.length>1&&/^(ST|STREET|AV|AVE|AVENUE|BLVD|BOULEVARD|HWY|HIGHWAY|RD|ROAD|DR|DRIVE|CT|COURT|TER|TERRACE|PL|PLACE|LN|LANE|WAY)$/.test(tokens.at(-1)))tokens.pop();
    if(!tokens.length)return null;
    clauses.push(`SITUS_STREET_NAME LIKE '${tokens.join(' ')}%'`);
    return {where:clauses.join(' AND ')};
  }
  if(!window.L){
    $('aerial').textContent='The map service is unavailable. Use county records for property details.';
    $('search').hidden=$('bases').hidden=true;
    $('info')?.setAttribute('hidden','');document.querySelector('.ra-info').hidden=true;return;
  }
  const map=L.map($('aerial'),{scrollWheelZoom:false,zoomControl:false,minZoom:11,maxZoom:20,attributionControl:true}).setView([26.098584,-80.183203],18);
  L.control.zoom({position:'bottomright'}).addTo(map);
  const air=L.tileLayer('https://tiles.arcgis.com/tiles/JMAJrTsHNLrSsWf5/arcgis/rest/services/2025_Aerials/MapServer/tile/{z}/{y}/{x}',{attribution:'Broward County · BCPA 2025',maxZoom:20});
  const roads=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',maxNativeZoom:19,maxZoom:20});
  function base(layer){
    for(const b of $('bases').children)b.setAttribute('aria-pressed',String(b.dataset.base===layer));
    if(layer==='air'){roads.remove();air.addTo(map)}else{air.remove();roads.addTo(map)}
  }
  let loaded=0;
  air.on('tileload',()=>loaded++).on('loading',()=>loaded=0).on('load',()=>{
    if(!loaded&&map.hasLayer(air)){base('roads');message($('hits'),'Aerial coverage unavailable here. Showing streets.')}
  });
  $('bases').onclick=e=>{if(e.target.dataset.base)base(e.target.dataset.base)};
  const polygons=L.layerGroup().addTo(map);
  let bounds, boundaries,wide=false;
  function resetZoom(){
    if(!bounds)return;
    if(wide)map.setView(bounds.getCenter(),13,{animate:false});
    else map.fitBounds(bounds,{padding:[56,56],maxZoom:19,animate:false});
    $('fit').textContent=wide?'Zoom to lot':'Zoom out';
  }
  $('fit').onclick=()=>{wide=!wide;resetZoom()};
  $('parcel-lines').onchange=()=>{
    if(!boundaries)return;
    if($('parcel-lines').checked)boundaries.addTo(map);
    else boundaries.remove();
  };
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
    $('parcel-lines').onchange();
  }).catch(()=>{const control=$('parcel-lines');control.parentElement.textContent='Neighborhood lines unavailable'});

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
  async function nearby(){
    const box=$('nearby'),data=await sample;
    if(!data||!point){box.textContent='Nearby records unavailable.';return}
    const radius=+$('radius').value*1609.344;
    const hits=[];
    for(const [kind,label] of Object.entries({planning:'Planning',permits:'Permit',faa:'FAA'})){
      for(const r of data[kind]){
        const distance=point.distanceTo([r[2],r[3]]);
        if(distance<=radius)hits.push({kind,label,distance,r});
      }
    }
    hits.sort((a,b)=>a.distance-b.distance);
    box.replaceChildren();
    const status=document.createElement('p');
    status.textContent=hits.length?`${hits.length} in this sample`:'No matches in this sample.';
    box.append(status);
    for(const {label,r,distance,kind} of hits){
      const link=document.createElement('a');
      link.href=kind==='planning'?r[6]:kind==='permits'?'/fort-lauderdale/neighborhoods/?permit='+encodeURIComponent(r[0]):'https://oeaaa.faa.gov/oe3a/main/#/search/records';
      link.textContent=`${label} · ${r[0]} · ${(distance/1609.344).toFixed(2)} mi`;
      link.title=r[4]+' · '+r[1];box.append(link);
    }
  }
  $('radius').onchange=nearby;
  async function select(id,isExample=false){
    if(!/^[A-Z0-9]{12}$/.test(id))return;
    const token=++revision;
    const box=$('hits');
    message(box,isExample?'':'Checking the selected folio…');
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
      point=bounds.getCenter();
      const p=match[0].properties;
      $('place').textContent=addr(p)||'Selected parcel';
      $('status').textContent='Broward County · matched folio';
      $('folio').textContent='Folio '+id+(p.SITUS_ZIP_CODE?' · ZIP '+p.SITUS_ZIP_CODE:'');
      $('street').hidden=false;
      $('street').href=`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${point.lat},${point.lng}`;
      $('appraiser').href='https://bcpa.net/RecInfo.asp?URL_Folio='+id;
      const street=addr(p),city=point.lat>26.07&&point.lat<26.22&&boundaries&&boundaries.getBounds().contains(point);
      $('permits').hidden=!street||!city;
      $('permits').href='/search/?q='+encodeURIComponent(street);
      $('brief').href='/site-brief/'+(street?'?address='+encodeURIComponent(street):'')+'#request';
      $('link').href='/research/?parcel='+id+'#parcel';$('link').textContent='Copy link to this property';
      if(!isExample||new URLSearchParams(location.search).has('parcel')){const u=new URL(location.href);u.search='?parcel='+id;u.hash='parcel';history.replaceState(null,'',u);}
      const story=stories[id];
      $('related').hidden=!story;
      if(story){const a=document.createElement('a');a.href=story[0];a.textContent='Our story: '+story[1];$('related').replaceChildren(a);}
      if(isExample){
        const other=rows.filter(f=>f.properties.FOLIO==='504217100140');
        const south=L.geoJSON(other,{style:{color:'#6affed',fillColor:'#34e7d8',weight:3,fillOpacity:.16},interactive:false});
        south.addTo(polygons);
        bounds.extend(south.getBounds());
        $('status').textContent='Chula Vista Isles · a two-lot proposal';
        $('place').textContent='1769 & 1841 SW 29 Ave';
        $('folio').textContent='Gold · 1769 (selected)   /   Teal · 1841';
        $('appraiser').textContent='1769 property card ↗';
      } else $('appraiser').textContent='County record ↗';
      wide=false;resetZoom();
      message(box,'');
      nearby();
    }catch{
      if(token!==revision)return;
      if(!point){
        $('status').textContent='Parcel outline unavailable';
        $('place').textContent='Broward County';
        $('street').hidden=true;
        $('appraiser').href='https://bcpa.net/';
      }
      message(box,'No verified outline returned. '+(point?'The previous property is still shown. ':'')+'Try another folio or check county records.');
    }
  }
  $('search').onsubmit=async e=>{
    e.preventDefault();
    const box=$('hits'),input=parse($('search').querySelector('input').value);
    const token=++revision;
    if(!input){message(box,'Enter a house number and street, such as 6000 N Federal Hwy, or a 12-character Broward folio.');return}
    if(input.folio){select(input.folio);return}
    message(box,'Finding matching addresses…');
    try{
      const rows=await query(input.where,false);
      if(token!==revision)return;
      const choices=new Map();
      for(const {properties:p} of rows)if(/^[A-Z0-9]{12}$/.test(p.FOLIO))choices.set(p.FOLIO,p);
      if(!choices.size){message(box,'No address matched. Try a shorter street name or enter the county folio.');return}
      box.textContent=choices.size===12?'First matches · choose a property':'Choose a property';
      for(const [folio,p] of choices)box.append(btn(`${addr(p)} · ${p.SITUS_ZIP_CODE||''} · ${folio}`,()=>select(folio)));
    }catch{if(token===revision)message(box,'County address search is unavailable. Try a verified folio.')}
  };

  new IntersectionObserver(([e],obs)=>{
    if(!e.isIntersecting)return;
    obs.disconnect();map.invalidateSize();base('air');
    const asked=new URLSearchParams(location.search).get('parcel')||'504217100130';
    if(!revision)select(asked,asked==='504217100130');

  },{rootMargin:'420px'}).observe($('aerial'));
})();
