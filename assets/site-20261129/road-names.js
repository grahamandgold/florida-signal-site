// Road names for the maps that have no street layer of their own. The names come from one file on this site,
// so printing them never tells another service where the reader is looking. publication-client/road_names.py makes it.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FloridaSignalRoads = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const ROOT = '/assets/site-20261129/', files = {};
  function unpack(data) {
    if (data?.version !== 1 || !Array.isArray(data.roads)) throw Error('Road names unreadable');
    return data.roads.map(([name, kind, flat]) => {
      const points = []; let x = 0, y = 0;
      for (let i = 0; i < flat.length; i += 3) { x += flat[i]; y += flat[i + 1]; points.push([data.west + x / 1e5, data.south + y / 1e5, flat[i + 2]]); }
      return { name, kind, points };
    }).sort((a, b) => a.kind - b.kind);
  }
  // Local streets as drawn lines: [[lon, lat], ...] each.
  function unpackLines(data) {
    if (data?.version !== 1 || !Array.isArray(data.lines)) throw Error('Street lines unreadable');
    return data.lines.map(flat => { const out = []; let x = 0, y = 0; for (let i = 0; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; out.push([data.west + x / 4e4, data.south + y / 4e4]); } return out; });
  }
  function load(name = 'road-names') {
    files[name] = files[name] || fetch(ROOT + name + '.json').then(r => { if (!r.ok) throw Error('Road file unavailable'); return r.json(); }).then(name === 'road-lines' ? unpackLines : unpack);
    files[name].catch(() => { delete files[name]; });
    return files[name];
  }
  const hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  /* Chooses labels that fit. `place` turns longitude and latitude into map units, `blocked` lists boxes to keep clear.
     Bigger roads go first, and a name repeats only when the map is wide enough to need it. */
  function choose(roads, { box, place, width, height, size, kinds = 2, limit = 40, blocked = [], repeat = Math.max(width, height) * .7 }) {
    const used = blocked.slice(), out = [], mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    for (const road of roads) {
      if (road.kind > kinds) break;
      const near = road.points.filter(p => p[0] > box[0] && p[0] < box[2] && p[1] > box[1] && p[1] < box[3])
        .sort((a, b) => Math.hypot(a[0] - mid[0], a[1] - mid[1]) - Math.hypot(b[0] - mid[0], b[1] - mid[1]));
      const mine = [];
      for (const [lon, lat, angle] of near) {
        const [x, y] = place(lon, lat), w = road.name.length * size * .55 + size * .6, h = size * 1.35, r = angle * Math.PI / 180;
        const dx = (Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r))) / 2, dy = (Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r))) / 2;
        const spot = [x - dx, y - dy, x + dx, y + dy];
        if (spot[0] < 2 || spot[1] < 2 || spot[2] > width - 2 || spot[3] > height - 2) continue;
        if (mine.some(m => Math.hypot(m[0] - x, m[1] - y) < repeat) || used.some(u => hits(spot, u))) continue;
        mine.push([x, y]); used.push(spot); out.push({ name: road.name, kind: road.kind, x, y, angle });
        if (out.length >= limit) return out;
      }
    }
    return out;
  }
  /* Leaflet maps. `kinds(zoom)` says which roads to name at a zoom: 0 highways, 1 main roads, 2 every street, -1 none. */
  function attach(map, { kinds, file = 'road-names', size = 13, limit = 40, avoid, clear = [[0, 0, 64, 112]] }) {
    const layer = document.createElement('div');
    layer.className = 'road-names'; layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:absolute;inset:0;z-index:420;pointer-events:none;overflow:hidden';
    map.getContainer().append(layer);
    let roads = [], later;
    const draw = () => {
      const level = kinds(map.getZoom()), { x: width, y: height } = map.getSize();
      if (level < 0 || !roads.length || !width) return layer.replaceChildren();
      const b = map.getBounds(), own = map.getContainer().getBoundingClientRect();
      const blocked = [...clear, [width - 260, height - 26, width, height]];
      for (const el of avoid ? map.getContainer().querySelectorAll(avoid) : []) { const r = el.getBoundingClientRect(); if (r.width) blocked.push([r.left - own.left - 3, r.top - own.top - 3, r.right - own.left + 3, r.bottom - own.top + 3]); }
      layer.replaceChildren(...choose(roads, { box: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], width, height, size, limit, kinds: level, blocked,
        place: (lon, lat) => { const p = map.latLngToContainerPoint([lat, lon]); return [p.x, p.y]; } }).map(r => {
        const tag = document.createElement('span'); tag.textContent = r.name;
        tag.style.cssText = `position:absolute;left:${r.x}px;top:${r.y}px;transform:translate(-50%,-50%) rotate(${r.angle}deg);font:650 ${size}px/1 var(--sans,Inter,sans-serif);color:#fff;white-space:nowrap;text-shadow:0 0 3px #061524,0 0 3px #061524,0 1px 5px #061524,0 0 8px #061524`;
        return tag;
      }));
    };
    map.on('movestart zoomstart', () => { layer.style.visibility = 'hidden'; });
    map.on('moveend zoomend resize', () => { layer.style.visibility = ''; requestAnimationFrame(draw); clearTimeout(later); later = setTimeout(draw, 450); }); // Again once the place names settle.
    load(file).then(all => { roads = all; draw(); later = setTimeout(draw, 900); }).catch(() => { /* The map works without names. */ });
    return { draw };
  }
  return Object.freeze({ load, unpack, unpackLines, choose, attach });
});
