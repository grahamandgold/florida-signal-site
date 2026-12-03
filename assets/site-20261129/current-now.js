(function(root,factory){
  const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
  if(root&&root.document){root.FloridaSignalNow=api;api.mount(root);}
})(typeof window==='undefined'?null:window,function(){
  'use strict';
  const ZONE='America/New_York',DAY=86400000;
  function instant(v){return typeof v==='string'&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v))?Date.parse(v):null;}
  function date(v){const t=instant(v);return t===null?'Date unavailable':new Intl.DateTimeFormat('en-US',{timeZone:ZONE,month:'short',day:'numeric',year:'numeric'}).format(t);}
  function exact(v){const t=instant(v);return t===null?'Date unavailable':new Intl.DateTimeFormat('en-US',{timeZone:ZONE,month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(t);}
  function timestamp(v,now=Date.now(),kind='published'){
    const t=instant(v);if(t===null||t>now)return 'Date unavailable';
    return (kind==='updated'?'Updated ':'')+date(v);
  }
  function upcoming(rows,now=Date.now(),maxAge=36*3600000){
    const parts=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now),get=k=>parts.find(p=>p.type===k).value,today=get('year')+'-'+get('month')+'-'+get('day');
    return rows.filter(m=>m.status==='scheduled'&&(instant(m.starts_at)>now||(m.time_precision==='date'&&/^\d{4}-\d{2}-\d{2}$/.test(m.date||'')&&Number.isFinite(Date.parse(m.date+'T00:00:00Z'))&&new Date(m.date+'T00:00:00Z').toISOString().slice(0,10)===m.date&&m.date>=today))&&instant(m.verified_at)!==null&&now-instant(m.verified_at)>=0&&now-instant(m.verified_at)<=maxAge).sort((a,b)=>{const at=instant(a.starts_at),bt=instant(b.starts_at);if(at!==null&&bt!==null)return at-bt;const day=m=>m.date||new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(instant(m.starts_at));return day(a).localeCompare(day(b))||(at===null&&bt===null?0:at===null?1:-1);});
  }
  function canAdvance(s){return !s.paused&&!s.hovered&&!s.focused&&s.visible&&!s.hidden&&!s.reduced;}
  function mount(w){
    const doc=w.document;
    function updateTimes(){doc.querySelectorAll('time[data-story-time]').forEach(el=>{el.textContent=timestamp(el.dateTime,Date.now(),el.dataset.storyTime);el.title=exact(el.dateTime);});}
    updateTimes();if(doc.querySelector('time[data-story-time]'))w.setInterval(updateTimes,60000);
    doc.querySelectorAll('[data-meeting-list]').forEach(list=>{
      function updateList(){let shown=0;list.querySelectorAll('[data-calendar-item]').forEach(el=>{const valid=upcoming([{starts_at:el.dataset.startsAt,verified_at:el.dataset.verifiedAt,status:el.dataset.status||'scheduled',date:el.dataset.date,time_precision:el.dataset.timePrecision}]).length===1;el.hidden=!valid;if(valid)shown++;});list.querySelector('[data-calendar-empty]').hidden=shown>0;}
      updateList();w.setInterval(updateList,60000);
    });
    doc.querySelectorAll('[data-current-now]').forEach(ribbon=>{
      const reduced=w.matchMedia('(prefers-reduced-motion: reduce)');
      ribbon.querySelectorAll('[data-ribbon-lane]').forEach(lane=>{
        let index=0,paused=false,hovered=false,focused=false,visible=true,touchX=null,touchY=null;
        let items=[...lane.querySelectorAll('[data-ribbon-item]')];
        const label=lane.dataset.ribbonLane,prev=lane.querySelector('[data-ribbon-prev]'),next=lane.querySelector('[data-ribbon-next]'),pause=lane.querySelector('[data-ribbon-pause]'),count=lane.querySelector('[data-ribbon-count]'),announcer=lane.querySelector('[data-ribbon-status]'),empty=lane.querySelector('[data-ribbon-empty]');
        try{paused=w.localStorage.getItem('fs-ribbon-paused-'+label)==='true';}catch(_){}
        function eligible(el){return label!=='meetings'||upcoming([{starts_at:el.dataset.startsAt,verified_at:el.dataset.verifiedAt,status:el.dataset.status,date:el.dataset.date,time_precision:el.dataset.timePrecision}]).length===1;}
        function refresh(){
          if(items[index]?.contains(doc.activeElement))return;
          items=items.filter(el=>{if(eligible(el))return true;el.hidden=true;el.dataset.expired='true';return false;});
          index=items.length?index%items.length:0;
          if(empty)empty.hidden=items.length>0;
          render(false);
        }
        function render(announce){
          items.forEach((el,i)=>{el.hidden=i!==index;});
          if(count)count.textContent=items.length?(index+1)+' / '+items.length:'—';
          [prev,next,pause].forEach(b=>{if(b)b.disabled=items.length<2;});
          pause?.setAttribute('aria-pressed',String(paused));
          if(pause){pause.setAttribute('aria-label',(paused?'Play':'Pause')+' '+label+' rotation');pause.textContent=paused?'▶':'Ⅱ';}
          if(announce&&announcer)announcer.textContent=items[index]?.innerText||'No item available';
        }
        function step(dir,manual){if(items.length<2)return;if(items[index]?.contains(doc.activeElement))return;index=(index+dir+items.length)%items.length;render(manual);}
        prev?.addEventListener('click',()=>step(-1,true));next?.addEventListener('click',()=>step(1,true));pause?.addEventListener('click',()=>{paused=!paused;try{w.localStorage.setItem('fs-ribbon-paused-'+label,String(paused));}catch(_){}render(false);});
        lane.addEventListener('mouseenter',()=>hovered=true);lane.addEventListener('mouseleave',()=>hovered=false);
        lane.addEventListener('focusin',()=>focused=true);lane.addEventListener('focusout',()=>{w.setTimeout(()=>focused=lane.contains(doc.activeElement),0);});
        lane.addEventListener('keydown',e=>{if(!e.target.matches('[data-ribbon-prev],[data-ribbon-next],[data-ribbon-pause]'))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step(e.key==='ArrowLeft'?-1:1,true);}});
        lane.addEventListener('touchstart',e=>{touchX=e.touches[0]?.clientX;touchY=e.touches[0]?.clientY;},{passive:true});
        lane.addEventListener('touchend',e=>{if(touchX===null)return;const dx=(e.changedTouches[0]?.clientX||0)-touchX,dy=(e.changedTouches[0]?.clientY||0)-touchY;touchX=null;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)step(dx>0?-1:1,true);},{passive:true});
        if(w.IntersectionObserver)new w.IntersectionObserver(entries=>visible=entries[0].isIntersecting,{threshold:.25}).observe(lane);
        refresh();w.setInterval(()=>{refresh();if(canAdvance({paused,hovered,focused,visible,hidden:doc.hidden,reduced:reduced.matches}))step(1,false);},8000);
      });
    });
  }
  return {instant,date,exact,timestamp,upcoming,canAdvance,mount};
});
