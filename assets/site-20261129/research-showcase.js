(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else api.mount(root);})(typeof window!=='undefined'?window:undefined,function(){
  'use strict';
  const BASE='https://jrjewmzkyluxdywyusrw.supabase.co/rest/v1/';
  const KEY='sb_publishable_dEyBjKE_vcTj3YYx4p6XvA_xnkVW3Wb';
  const FEEDS=[['permits','Fort Lauderdale permits'],['pdmr','Early planning requests'],['broward','Broward verified recordings'],['clerk-preliminary','Broward preliminary index'],['sunbiz','Florida company filings'],['fdep','Environmental permits'],['faa','FAA obstruction cases'],['meetings','Official meeting calendars']];
  const count=x=>Number.isSafeInteger(x)&&x>=0?x:null;
  function snapshot(rows){
    const row=Array.isArray(rows)&&rows[0],p=row?.payload,s=p?.stats;
    if(!s||typeof s!=='object')throw new Error('Snapshot unavailable');
    const permits=count(s.permits_total),recordings=count(s.broward_docs),linked=count(s.p_parcel);
    return {permits,recordings,total:permits!==null&&recordings!==null?count(permits+recordings):null,linked,coverage:permits>0&&linked!==null&&linked<=permits?Math.round(linked/permits*100):null,updated:row.updated_at,recordingThrough:s.broward_fresh,types:Array.isArray(p.ptypes)?p.ptypes:[],values:Array.isArray(p.valdist)?p.valdist:[]};
  }
  function feeds(health){if(!Array.isArray(health?.sources))throw new Error('Coverage unavailable');const items=FEEDS.filter(([id])=>health.sources.some(s=>s.id===id)).map(([id,label])=>({id,label,status:health.sources.find(s=>s.id===id).status}));if(!items.length)throw new Error('Coverage unavailable');return items;}
  function dateWindow(instant=new Date()){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(instant),part=k=>parts.find(p=>p.type===k).value;
    const end=part('year')+'-'+part('month')+'-'+part('day'),start=new Date(end+'T12:00:00Z');start.setUTCDate(start.getUTCDate()-13);
    return {start:start.toISOString().slice(0,10),end};
  }
  function applicationSeries(rows,window,capped=false){
    if(!Array.isArray(rows))throw new Error('Applications unavailable');
    const days=[];let total=0;
    for(let i=0;i<14;i++){const d=new Date(window.start+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);days.push({date:d.toISOString().slice(0,10),n:0});}
    for(const row of rows){const date=String(row?.applied_date||'').slice(0,10),day=days.find(d=>d.date===date);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('Application dates unreadable');if(day){day.n++;total++;}}
    return {days,total,capped,...window};
  }
  function mount(w){
    const d=w.document;if(!d.querySelector('[data-research-showcase]'))return;
    const nf=new Intl.NumberFormat('en-US'),fmt=x=>x===null?'—':nf.format(x);
    const all=q=>[...d.querySelectorAll(q)];
    const text=(q,value)=>all(q).forEach(e=>e.textContent=value);
    function date(value){if(!value)return 'date unavailable';const x=new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T12:00:00Z':value);return Number.isNaN(x.valueOf())?'date unavailable':x.toLocaleDateString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric'});}
    function node(tag,value,cls){const e=d.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e;}
    async function json(url,options={}){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);try{for(let attempt=0;attempt<2;attempt++){const r=await w.fetch(url,{...options,credentials:'omit',signal:controller.signal});if(attempt===0&&r.status>=500){await new Promise(resolve=>w.setTimeout(resolve,300));continue;}if(!r.ok)throw new Error('Data unavailable ('+r.status+')');return await r.json();}}finally{clearTimeout(timer);}}
    const read=(table,params)=>json(BASE+table+'?'+new URLSearchParams(params),{headers:{apikey:KEY,Accept:'application/json'}});
    function bars(target,items,labelKey){
      const clean=items.filter(x=>typeof x?.[labelKey]==='string'&&count(x.n)!==null).slice(0,6);
      all(target).forEach(root=>{root.replaceChildren();if(!clean.length){root.append(node('p','This chart is unavailable. Open the Data Room for the source check.','research-unavailable'));return;}
        const max=Math.max(...clean.map(x=>x.n),1);
        clean.forEach(x=>{const row=node('div',undefined,'research-bar-row'),label=node('span',x[labelKey]),rail=node('div',undefined,'research-bar-rail'),fill=node('i'),value=node('strong',fmt(x.n));fill.style.width=(x.n/max*100)+'%';rail.append(fill);label.title=x[labelKey];row.append(label,value,rail);root.append(row);});
      });
    }
    read('dashboard_cache',{select:'payload,updated_at',id:'eq.1'}).then(snapshot).then(s=>{
      text('[data-record-total]',fmt(s.total));text('[data-permit-total]',fmt(s.permits));text('[data-recording-total]',fmt(s.recordings));text('[data-parcel-linked]',fmt(s.linked));text('[data-parcel-coverage]',s.coverage===null?'—':s.coverage+'%');
      all('[data-coverage-ring]').forEach(e=>e.style.setProperty('--coverage',s.coverage===null?'0':s.coverage));
      text('[data-snapshot-date]','Indexed totals · snapshot updated '+date(s.updated));
      text('[data-recording-date]','Verified Broward instruments through '+date(s.recordingThrough));text('[data-recording-through]','Through '+date(s.recordingThrough));
      text('[data-chart-snapshot]','Dashboard snapshot · updated '+date(s.updated));
      bars('[data-type-bars]',s.types,'t');bars('[data-value-bars]',s.values,'b');
    }).catch(()=>{
      text('[data-snapshot-date]','Indexed totals are temporarily unavailable. Open the Data Room for source status.');
      text('[data-recording-date]','Recording coverage date unavailable.');
      text('[data-chart-snapshot]','The source snapshot could not be loaded.');
      all('[data-type-bars],[data-value-bars]').forEach(e=>e.replaceChildren(node('p','Chart unavailable. Please use the full Data Room.','research-unavailable')));
    });
    json(/^(localhost|127\.0\.0\.1)$/.test(w.location.hostname)?'/api/data-health':'https://api.thefloridasignal.com/api/data-health').then(feeds).then(items=>{
      text('[data-feed-count]',String(items.length));
      all('[data-source-feeds]').forEach(root=>{root.replaceChildren();items.forEach(item=>{const row=node('a',undefined,'research-feed');row.href='/fort-lauderdale/method/#source-health';const label=node('span',item.label),status=node('small',item.status==='current'?'Current':item.status==='stale'?'Source date lag':item.status==='delayed'?'Source delay':'Check source');status.dataset.state=item.status;row.append(label,status);root.append(row);});});
    }).catch(()=>{text('[data-feed-count]','—');all('[data-source-feeds]').forEach(e=>e.replaceChildren(node('p','Source coverage is temporarily unavailable. Check Sources & method.','research-unavailable')));});
    const window=dateWindow();
    (async()=>{const rows=[];let capped=false;for(let offset=0;offset<6000;offset+=1000){const batch=await read('permits',{select:'applied_date',and:'(applied_date.gte.'+window.start+',applied_date.lte.'+window.end+')',order:'applied_date.asc,permit_number.asc',limit:'1000',offset:String(offset)});if(!Array.isArray(batch))throw new Error('Applications unreadable');rows.push(...batch);if(batch.length<1000)break;if(offset===5000)capped=true;}return applicationSeries(rows,window,capped);})().then(series=>{
      text('[data-application-total]',fmt(series.total));text('[data-application-unit]',series.capped?'filings sampled':'applications filed');
      text('[data-application-window]','Applied '+date(series.start)+'–'+date(series.end)+' · Fort Lauderdale'+(series.capped?' · capped at 6,000 records':''));
      all('[data-application-chart]').forEach(root=>{root.replaceChildren();root.setAttribute('aria-label',fmt(series.total)+' permit applications in the displayed application-date window'+(series.capped?', capped sample':''));const max=Math.max(...series.days.map(x=>x.n),1);series.days.forEach((day,i)=>{const col=node('div',undefined,'research-day'),n=node('span',fmt(day.n),'research-day-count'),bar=node('i'),label=node('small',day.date.slice(8));bar.style.height=Math.max(day.n?3:0,day.n/max*100)+'%';bar.title=date(day.date)+': '+fmt(day.n)+' applications';if(i===13)bar.className='research-day-today';const rail=node('div',undefined,'research-day-rail');rail.append(bar);col.append(n,rail,label);root.append(col);});});
    }).catch(error=>{if(/^(localhost|127\.0\.0\.1)$/.test(w.location.hostname))w.console.warn('Research application query:',error);text('[data-application-total]','—');text('[data-application-unit]','Source check needed');text('[data-application-window]','Application data is temporarily unavailable. Check the source in the Data Room.');all('[data-application-chart]').forEach(e=>{e.setAttribute('aria-label','Application data unavailable');e.replaceChildren(node('p','Open the Data Room to check the source.','research-unavailable'));});});
  }
  return Object.freeze({snapshot,feeds,dateWindow,applicationSeries,mount});
});
