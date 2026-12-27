// The homepage runs its own layer controls. Keep its frame and third-party embeds independent.
(() => {
  if (!window.L?.Map) return;
  const params = new URLSearchParams(location.search);
  if (params.has('embed') && !['live-map','in-research-map'].includes(window.frameElement?.id)) return;
  const towns = JSON.parse(document.currentScript.dataset.anchors);
  const ids = ['full-map', 'data-room-map', 'home-map', 'storm-spotlight-map', 'meeting-spotlight-map', 'signal-spotlight-map', 'agenda-recon-map'];
  const priority = ['Fort Lauderdale','Hollywood','Pompano Beach','Oakland Park','Wilton Manors',
    'Dania Beach','Plantation','Lauderhill','Sunrise','Lauderdale Lakes','Davie'];
  const rank = name => priority.includes(name) ? priority.indexOf(name) : 100;
  towns.sort(([a],[b])=>rank(a)-rank(b));
  document.documentElement.classList.add('inside-atlas');
  L.MarkerClusterGroup?.addInitHook(function () {
    // Larger groups at overview zoom free space for names. Keep the original street radius.
    const size=this.options.maxClusterRadius;
    this.options.maxClusterRadius=z=>z<=12 ? (innerWidth<600 ? 70 : 60) : (typeof size==='function'?size(z):size);
  });
  L.Map.addInitHook(function () {
    const map = this;
    const box = map.getContainer();
    if (!ids.includes(box.id)) return;
    map.whenReady(() => {
      // Match the homepage's locally drawn Census overview at county zoom.
      // Keep street tiles underneath for pan, zoom and an unavailable overview.
      const pane = map.createPane('inside-geography');
      pane.style.zIndex = '230';
      pane.style.pointerEvents = 'none';
      const overview = L.imageOverlay('/assets/site-20261129/broward.svg',
        [[25.92,-80.5],[26.36,-79.98]], {pane:'inside-geography', interactive:false,
          attribution:'<a href="https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html">U.S. Census Bureau, TIGER/Line 2025</a>'});
      const area = L.latLngBounds([[25.981,-80.48],[26.315,-80.06]]);
      let failed=false;
      const update = () => {
        const active=!failed && map.getZoom()<=12 && area.contains(map.getCenter());
        if (active && !map.hasLayer(overview)) overview.addTo(map);
        if (!active && map.hasLayer(overview)) map.removeLayer(overview);
      };
      overview.on('error',()=>{failed=true;update()});
      map.on('moveend zoomend',update);
      update();
      const labels = document.createElement('div');
      labels.className='in-towns';
      labels.setAttribute('aria-hidden','true');
      box.append(labels);
      // The street layer has its own names. The county drawing gets the main roads.
      window.FloridaSignalRoads?.attach(map,{file:'road-names-main',kinds:z=>map.hasLayer(overview)&&z>=12?1:-1,size:11,limit:12,avoid:'.in-towns span,.fs-area-labels span,.leaflet-control,.map-key,.map-reset-control'});
      const intersects=([l,t,r,b],[x,y,w,h])=>l<w && r>x && t<h && b>y;
      let pending=false;
      const draw=()=>{
        pending=false;
        labels.replaceChildren();
        if (!box.isConnected || !map.hasLayer(overview)) return;
        const {x:w,y:h}=map.getSize();
        const origin=box.getBoundingClientRect();
        const occupied=[];
        box.querySelectorAll('.leaflet-control,.map-key,.map-reset-control,.leaflet-popup,.leaflet-marker-icon,.map-publish-tools,.surface-publish').forEach(el=>{
          const r=(el.querySelector('.fs-record-marker span, .marker-cluster div')||el).getBoundingClientRect();
          if(r.width && r.height && el.style.opacity!=='0')
            occupied.push([r.left-origin.left,r.top-origin.top,r.right-origin.left,r.bottom-origin.top]);
        });
        for (const [name,lat,lon] of towns) {
          const {x,y}=map.latLngToContainerPoint([lat,lon]);
          if(x<0||y<0||x>w||y>h||(map.getZoom()<11 && rank(name)>5)) continue;
          const label=document.createElement('span');
          label.textContent=name;
          labels.append(label);

          let placed=false;
          for(const compact of [false,true]){
            if(placed || (compact && !name.includes(' '))) break;
            label.classList.toggle('in-compact',compact);
            const width=label.offsetWidth, height=label.offsetHeight;
            const delta=rank(name)<6 ? 54 : 32;
            // Prefer the geographic anchor. Tuck the name into a nearby gap if blocked.
            for(let radius=0;!placed && radius<=delta;radius+=6){
              const steps=radius ? 16 : 1;
              for(let i=0;i<steps;i++){
                const angle=2*Math.PI*i/steps;
                const l=Math.round(x-width/2+radius*Math.cos(angle));
                const t=Math.round(y-height/2+radius*Math.sin(angle));
                const bounds=[l-2,t-2,l+width+2,t+height+2];
                if (l<3 || l+width>w-3 || t<3 || t+height>h-3 || occupied.some(b=>intersects(bounds,b))) continue;
                label.style.left=l+'px';label.style.top=t+'px';
                occupied.push(bounds);placed=true;break;
              }
            }
          }
          if(!placed) label.remove();
        }
      };
      const schedule=()=>{if(!pending){pending=true;requestAnimationFrame(draw)}};
      map.on('movestart',()=>labels.replaceChildren());
      map.on('moveend resize zoomend layeradd layerremove popupopen popupclose',schedule);
      document.fonts.ready.then(schedule);
      // Keep the key within reach, but leave the map clear until it is requested.
      queueMicrotask(()=>{
        const key=box.querySelector('.map-key');
        if(key) {key.open=false; key.addEventListener('toggle',schedule)}
        schedule();
      });
    });
  });
})();
