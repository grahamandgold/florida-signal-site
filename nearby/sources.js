// All reads are independent of the reader's search, precise location and radius.
// Public datasets only. A failed or delayed feed cannot masquerade as a zero.
(function(){
  'use strict';
  const client=window.FloridaSignalClient;
  const inside=window.FloridaSignalV1.inBroward;
  const base='/assets/site-20261129/';
  const county='https://officialrecords.broward.org/AcclaimWeb/';
  const air='https://oeaaa.faa.gov/oeaaa/oe3a/main/#/search/records';
  const dayLabel=day=>new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const dates=(a,b)=>dayLabel(a)+' – '+dayLabel(b);
  const colors={Plan:'#69e8db',Deed:'#ffce85',Easement:'#dab6ff',FAA:'#9cc9ff',Permit:'#f4f8ff'};
  const title={Plan:'Plans',Deed:'Deeds',Easement:'Easements',FAA:'FAA cases',Permit:'Permits'};
  const deed=(id,day,lat,lon,address,folio,kind)=>({id,day,lat,lon,address,folio,kind,url:county,source:'Clerk search'});
  const validDay=day=>/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day);
  function examples(sample){
    const result=[];
    for(const [id,day,lat,lon,address,folio,url] of sample.planning){
      if(!/^UDP-PDMR-\d+$/.test(id)||!validDay(day)||!inside(lat,lon)||!address||!/^\w{12}$/.test(folio)||
         !url.startsWith('https://aca-prod.accela.com/FTL/Cap/CapDetail.aspx?'))continue;
      result.push({id,day,lat,lon,address,folio,kind:'Plan',source:'City filing',url});
    }
    // Two reviewed deed chains from the public edition. No inferred mortgages,
    // no use of proximity as evidence of a common parcel or project.
    for(const [id,day,lat,lon,address,folio,,mortgage,,,request] of sample.sales){
      const plan=result.find(p=>p.id===request&&p.folio===folio&&p.day>day);
      if(!plan||!request||!validDay(day)||!inside(lat,lon)||!/^\d+$/.test(id)||!/^\d+$/.test(mortgage))continue;
      result.push({...deed(id,day,lat,lon,address,folio,'Deed'),linked:plan.id,mortgage,archive:true});
    }
    if(!result.length)throw Error('No checked examples');
    return result;
  }
  async function load(signal){
    const read=async url=>{
      const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal});
      if(!r.ok)throw Error('No data');
      return r.json();
    };
    const health=read(client.apiBase(location.hostname)+'/api/data-health').then(data=>{
      const reference=new Date(data.generated_at),age=Date.now()-reference.getTime();
      if(!(age>=-300000&&age<3600000))throw Error('Expired check');
      const sources=new Map(data.sources.map(r=>[r.id,r]));
      if(sources.get('supabase-sync')?.status!=='current')throw Error('Mirror unavailable');
      const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(reference);
      return {reference,sources,today};
    });
    const checks=[
      ['Planning requests',async()=>{
        const rows=examples(await read(base+'broward-sample.json'));
        const days=rows.filter(r=>r.kind==='Plan').map(r=>r.day).sort();
        return {rows,notice:'Fort Lauderdale · selected records, '+dates(days[0],days.at(-1))+'. Includes earlier deeds with a linked mortgage where reviewed.'};
      }],
      ['Deeds and easements',async()=>{
        const {today,sources}=await health;
        const layer=sources.get('property-transfer-snapshot'),clerk=sources.get('broward');
        const end=layer?.event_through;
        if(layer?.status!=='current'||!['current','delayed'].includes(clerk?.status)||!validDay(end)||
           end!==clerk.event_through||end>today||Date.parse(today)-Date.parse(end)>7*86400000)throw Error('Transfer check');
        const data=await client.countyRecords(fetch,'transfers',end,signal);
        const rows=data.rows.filter(r=>inside(r.latitude,r.longitude)).map(r=>deed(r.instrument_number,r.recording_date,
          r.latitude,r.longitude,r.address,r.folio_canonical,r.doc_type_code==='EAS'?'Easement':'Deed'));
        return {rows,warning:clerk.status==='delayed'?'Clerk records through '+dayLabel(end)+' (delayed)':'',
          notice:'Broward · '+dates(data.start,end)+'. One verified parcel per instrument. Only direct folio matches.'};
      }],
      ['FAA cases',async()=>{
        const {today,sources}=await health;
        if(sources.get('faa')?.status!=='current')throw Error('FAA check');
        const data=await client.countyRecords(fetch,'faa',today,signal);
        const rows=data.rows.filter(r=>inside(r.lat,r.lon)).map(r=>({id:r.asn,kind:'FAA',day:r.date_entered,lat:r.lat,lon:r.lon,
          description:(r.structure_type||'Structure').replaceAll('$',' ').toLowerCase()+(r.agl_height>0?' · '+r.agl_height+' ft above ground':''),
          place:r.nearest_city?'Near '+r.nearest_city:'FAA location',source:'FAA case search',url:air}));
        return {rows,notice:'Broward · '+dates(data.start,today)+'. Filed coordinates inside the county. Nearest city is a reference only.'};
      }],
      ['Permit filings',async()=>{
        const {reference,sources}=await health;
        const layer=sources.get('permits');
        if(layer?.status!=='current'||!validDay(layer.event_through))throw Error('Permit check');
        const data=await client.fieldRecords(fetch,reference,signal);
        if(layer.event_through<data.rows[0].applied_date||layer.event_through>data.day)throw Error('Permit dates');
        const rows=data.rows.filter(r=>inside(r.lat,r.lon)).map(r=>({id:r.permit_number,kind:'Permit',day:r.applied_date,lat:r.lat,lon:r.lon,
          address:r.address,description:r.permit_type,url:'/search/?field=permit_number&q='+encodeURIComponent(r.permit_number),source:'Permit record'}));
        return {rows,notice:'Fort Lauderdale · '+dates(data.start,data.day)+'. Includes revisions and administrative records.'};
      }]
    ];
    const [layers,context]=await Promise.all([
      Promise.allSettled(checks.map(([,run])=>run())),
      Promise.all([read(base+'ftl-neighborhoods.geojson'),read(base+'atlas-20261212.json')]).catch(()=>null)
    ]);
    const records=new Map(),notes=[],issues=[];
    layers.forEach((layer,i)=>{
      const label=checks[i][0];
      if(layer.status!=='fulfilled'||!layer.value.rows.length){
        issues.push(label+' unavailable');notes.push(label+' · unavailable for this check.');return;
      }
      const {rows,notice,warning}=layer.value;
      notes.push(label+' · '+notice);
      if(warning)issues.push(warning);
      for(const r of rows){
        const key=r.kind+':'+r.id;
        const prior=records.get(key);
        if(prior && (prior.folio!==r.folio||prior.day!==r.day)){
          records.delete(key);issues.push('Conflicting record withheld');continue;
        }
        records.set(key,{...prior,...r});
      }
    });
    notes.push('Environmental records are excluded pending source verification. Meetings are listed separately by date.');
    return {records:[...records.values()],issues,notes,context};
  }
  // An association is context for the selected point, never the radius.
  function inRing(lat,lon,ring){
    let hit=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [x,y]=ring[i],[px,py]=ring[j];
      if((y>lat)!==(py>lat)&&lon<(px-x)*(lat-y)/(py-y)+x)hit=!hit;
    }
    return hit;
  }
  function areas(point,context){
    if(!context)return [];
    const [geo,atlas]=context;
    if(!Array.isArray(geo?.features)||!Array.isArray(atlas))return [];
    const names=new Set();
    for(const {geometry,properties} of geo.features){
      if(geometry?.type!=='Polygon')continue;
      const [edge,...holes]=geometry.coordinates;
      if(inRing(point.lat,point.lon,edge)&&!holes.some(h=>inRing(point.lat,point.lon,h)))names.add(properties.OFFICIALNAME);
    }
    // The polygon collection and atlas in this context cover Fort Lauderdale only.
    return atlas.filter(r=>names.has(r.official)).map(r=>({...r,city:'Fort Lauderdale'}));
  }
  window.NearbySources={load,areas,colors,title,dayLabel};
})();
