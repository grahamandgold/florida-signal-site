(function(root,factory){
  const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
  if(root&&root.document){root.FloridaSignalNow=api;api.mount(root);}
})(typeof window==='undefined'?null:window,function(){
  'use strict';
  const ZONE='America/New_York',DAY=86400000;
  function instant(v){return typeof v==='string'&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v))?Date.parse(v):null;}
  // AP style: Jan., Feb., Aug., Sept., Oct., Nov. and Dec. are abbreviated. March through July are not.
  const MONTHS=['Jan.','Feb.','March','April','May','June','July','Aug.','Sept.','Oct.','Nov.','Dec.'];
  function date(v){const t=instant(v);if(t===null)return 'Date unavailable';const p=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,month:'numeric',day:'numeric',year:'numeric'}).formatToParts(t),get=k=>p.find(x=>x.type===k).value;return MONTHS[get('month')-1]+' '+get('day')+', '+get('year');}
  function exact(v){const t=instant(v);return t===null?'Date unavailable':new Intl.DateTimeFormat('en-US',{timeZone:ZONE,month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(t);}
  function timestamp(v,now=Date.now(),kind='published'){
    const t=instant(v);if(t===null||t>now)return 'Date unavailable';
    return (kind==='updated'?'Updated ':'')+date(v);
  }
  function upcoming(rows,now=Date.now(),maxAge=36*3600000){
    const parts=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now),get=k=>parts.find(p=>p.type===k).value,today=get('year')+'-'+get('month')+'-'+get('day');
    return rows.filter(m=>m.status==='scheduled'&&(instant(m.starts_at)>now||(m.time_precision==='date'&&/^\d{4}-\d{2}-\d{2}$/.test(m.date||'')&&Number.isFinite(Date.parse(m.date+'T00:00:00Z'))&&new Date(m.date+'T00:00:00Z').toISOString().slice(0,10)===m.date&&m.date>=today))&&instant(m.verified_at)!==null&&now-instant(m.verified_at)>=0&&now-instant(m.verified_at)<=maxAge).sort((a,b)=>{const at=instant(a.starts_at),bt=instant(b.starts_at);if(at!==null&&bt!==null)return at-bt;const day=m=>m.date||new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(instant(m.starts_at));return day(a).localeCompare(day(b))||(at===null&&bt===null?0:at===null?1:-1);});
  }
  // A streamed meeting stays up from its set start until four hours later, so people can still open the video.
  function running(m,now=Date.now()){const t=instant(m.starts_at);return m.status==='scheduled'&&t!==null&&t<=now&&now<t+4*3600000;}
  function mount(w){
    const doc=w.document;
    function updateTimes(){doc.querySelectorAll('time[data-story-time]').forEach(el=>{el.textContent=timestamp(el.dateTime,Date.now(),el.dataset.storyTime);el.title=exact(el.dateTime);});}
    updateTimes();if(doc.querySelector('time[data-story-time]'))w.setInterval(updateTimes,60000);
    doc.querySelectorAll('[data-meeting-list]').forEach(list=>{
      function updateList(){let shown=0;list.querySelectorAll('[data-calendar-item]').forEach(el=>{const days=Number(el.dataset.validDays)||0;const valid=upcoming([{starts_at:el.dataset.startsAt,verified_at:el.dataset.verifiedAt,status:el.dataset.status||'scheduled',date:el.dataset.date,time_precision:el.dataset.timePrecision}],Date.now(),days?days*DAY:undefined).length===1,on=el.dataset.watch!==undefined&&running({starts_at:el.dataset.startsAt,status:el.dataset.status||'scheduled'});el.toggleAttribute('data-running',on);el.hidden=!valid&&!on;if(!el.hidden)shown++;});list.querySelector('[data-calendar-empty]').hidden=shown>0;}
      updateList();w.setInterval(updateList,60000);
    });
  }
  return {instant,date,exact,timestamp,upcoming,running,mount};
});
