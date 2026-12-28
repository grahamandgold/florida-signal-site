// The Intelligence opening. Neighborhoods rise with the count for one kind of work, then the next; the week's filings are lights.
// Same data and geometry as publication-client/city.py. Nothing here is illustrative.
(async () => {
  const box = document.querySelector('.city[data-model]'), bar = document.querySelector('.city-bar');
  if (!box || !bar) return;
  const canvas = box.querySelector('canvas'), ink = canvas.getContext('2d'), tags = [...box.querySelectorAll('.city-tag')];
  const say = bar.querySelector('.city-say a'), note = bar.querySelector('small'), stop = bar.querySelector('.city-stop');
  const tabs = [...bar.querySelectorAll('.city-tabs button:not(.city-stop)')];
  let made;
  const ground = new Image();
  try {
    ground.src = box.dataset.ground;
    [made] = await Promise.all([fetch(box.dataset.model).then(r => r.ok ? r.json() : Promise.reject(r.status)), ground.decode()]);
  } catch { return; } // The still stays.
  const {scenes, areas, week, middle: [mx, my], lean, tall, reach} = made, shapes = areas.map(a => new Path2D(a[3]));
  const calm = matchMedia('(prefers-reduced-motion:reduce)'), HOLD = 5600, RISE = 1000, WAVE = 700;
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), css = c => `rgb(${c.map(Math.round)})`;
  const ramp = ['#25465c', '#285777', '#1b7896', '#1eabae', '#62e5cf'].map(rgb), base = rgb('#06182a'), gold = rgb('#ffcf4a'), white = [255, 255, 255];
  const roof = s => { const at = Math.min(ramp.length - 1.001, Math.max(0, s) * (ramp.length - 1)); return mix(ramp[at | 0], ramp[(at | 0) + 1], at % 1); };
  const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 3;
  const goal = scenes.map(s => { const top = Math.max(1, ...s.counts); return areas.map((_, i) => (s.counts[i] || 0) / top); });

  // The ground once, with its edges fading out.
  const land = document.createElement('canvas'); land.width = land.height = 1500;
  { const c = land.getContext('2d'), g = c.createRadialGradient(750, 750, 0, 750, 750, 750);
    c.drawImage(ground, 0, 0, 1500, 1500); g.addColorStop(.45, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.globalCompositeOperation = 'destination-in'; c.fillStyle = g; c.fillRect(0, 0, 1500, 1500); }
  const glow = document.createElement('canvas'); glow.width = glow.height = 64;
  { const c = glow.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(190,255,246,.95)'); g.addColorStop(.18, 'rgba(114,230,220,.6)'); g.addColorStop(1, 'rgba(114,230,220,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); }

  // Average width, so only the narrow shapes need the extra outline.
  const thin = areas.map(a => {
    let area = 0, edge = 0;
    for (const part of a[3].split('Z')) {
      const n = (part.match(/-?[\d.]+/g) || []).map(Number);
      for (let i = 0; i + 1 < n.length; i += 2) { const x = n[(i + 2) % n.length], y = n[(i + 3) % n.length]; area += n[i] * y - x * n[i + 1]; edge += Math.hypot(x - n[i], y - n[i + 1]); }
    }
    return Math.abs(area) / edge < 60;
  });
  let coarse = 1.1, slow = 0, skip = false, text = [], w = 0, h = 0, dpr = 1, scale = 1, left = 0, down = 0, scene = 0, since = 0, turned = 0, from = goal[0].map(() => 0), now = from.slice(), lit = 0, litFrom = 0;
  let playing = !calm.matches, chosen = false, seen = true, frame = 0, clock = 0, last = 0, lean2 = 0, aim = 0;
  const order = areas.map(a => (a[1] - 2985) / 1058 * .4 + (3106 - a[2]) / 1453 * .6); // The wave runs from the south up the coast.

  const fit = () => {
    const r = box.getBoundingClientRect(); w = r.width; h = r.height; dpr = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const phone = innerWidth < 760, room = phone ? w * 1.12 : w * .64;
    scale = Math.min(room / 1800, Math.max(h, phone ? 0 : 420) / (phone ? 1080 : 1160)); left = phone ? w * .5 : w - Math.min(room, 1800 * scale) * .5 - w * .002; down = h * (phone ? .6 : .475);
    // The longest caption sets the height, so nothing below moves when the picture changes.
    const p = say.parentElement; p.style.minHeight = ''; let most = 0;
    for (const s of scenes) { say.textContent = s.line; note.textContent = s.note; most = Math.max(most, p.offsetHeight); }
    p.style.minHeight = most + 'px'; words();
    text = [...box.closest('.opening').querySelectorAll('h1,.ra-dek,.open-find')].flatMap(el => { const g = document.createRange(); g.selectNodeContents(el); return [...g.getClientRects()]; }).map(c => [c.left - r.left, c.top - r.top, c.right - r.left, c.bottom - r.top]);
    draw();
  };
  const settle = t => { // Heights at this moment.
    const s = goal[scene], on = scenes[scene].key === 'week' ? 1 : 0;
    for (let i = 0; i < now.length; i++) now[i] = calm.matches ? s[i] : from[i] + (s[i] - from[i]) * ease((t - since - order[i] * WAVE) / RISE);
    lit = calm.matches ? on : litFrom + (on - litFrom) * ease((t - since) / (RISE + WAVE));
  };
  function draw() {
    if (!w) return;
    const t = clock, a = (made.turn + (calm.matches ? 0 : Math.sin(turned / 9000) * 7) + lean2 * 5) * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), k = scale * dpr;
    settle(t);
    const floor = z => ink.setTransform(cos * k, sin * lean * k, -sin * k, cos * lean * k, left * dpr - (mx * cos - my * sin) * k, down * dpr - ((mx * sin + my * cos) * lean + z) * k);
    const spot = (x, y, z) => [left + ((x - mx) * cos - (y - my) * sin) * scale, down + (((x - mx) * sin + (y - my) * cos) * lean - z) * scale];
    ink.setTransform(1, 0, 0, 1, 0, 0); ink.clearRect(0, 0, canvas.width, canvas.height);
    floor(0); ink.globalAlpha = .9; ink.drawImage(land, mx - reach, my - reach, 2 * reach, 2 * reach); ink.globalAlpha = 1;
    const lead = goal[scene].map(v => v === 1), tint = now.map((v, i) => { const c = roof(v); return lead[i] ? mix(c, gold, ease((t - since - order[i] * WAVE - 300) / 900) || (calm.matches ? 1 : 0)) : c; });
    if (calm.matches) lead.forEach((on, i) => { if (on) tint[i] = gold; });
    const size = now.map(v => v * tall), high = Math.max(...size), step = coarse / scale;
    ink.lineWidth = 1.6 / scale;
    // Slabs from the ground up. Whatever is higher is always nearer, so this order is exact.
    for (let z = 0; z <= high + step; z += step) {
      floor(z);
      for (let i = 0; i < size.length; i++) if (size[i] > z) {
        ink.fillStyle = ink.strokeStyle = css(mix(base, tint[i], .2 + .5 * z / tall)); ink.fill(shapes[i]);
        if (thin[i] && size[i] > 2 * step) ink.stroke(shapes[i]); // Keeps a sliver of a neighborhood solid between layers.
      }
      for (let i = 0; i < size.length; i++) if (size[i] <= z && size[i] > z - step) {
        floor(size[i]); ink.globalAlpha = size[i] > 1 ? .95 : .62 - .2 * lit; ink.fillStyle = css(tint[i]); ink.fill(shapes[i]);
        ink.globalAlpha = .75; ink.strokeStyle = css(mix(tint[i], white, size[i] > 1 ? .4 : .2)); ink.stroke(shapes[i]); ink.globalAlpha = 1; floor(z);
      }
    }
    ink.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (lit > .01) {
      ink.globalCompositeOperation = 'lighter';
      week.forEach(([x, y, n], i) => {
        const beat = calm.matches ? .8 : .72 + .28 * Math.sin(t / 620 + i * 2.4), up = lit * (22 + 34 * Math.sqrt(n)), [px, py] = spot(x, y, 0), top = py - up * scale, r = (11 + 6 * Math.min(4, Math.sqrt(n))) * scale ** .8 * beat;
        const g = ink.createLinearGradient(0, py, 0, top); g.addColorStop(0, 'rgba(114,230,220,.05)'); g.addColorStop(1, `rgba(140,255,236,${.75 * lit * beat})`);
        ink.strokeStyle = g; ink.lineWidth = 1.5; ink.beginPath(); ink.moveTo(px, py); ink.lineTo(px, top); ink.stroke();
        ink.globalAlpha = lit; ink.drawImage(glow, px - r, top - r, 2 * r, 2 * r); ink.globalAlpha = 1;
      });
      ink.globalCompositeOperation = 'source-over';
    }
    // Names on the leaders: the top one on a phone, up to three on a wider screen. A tie for the lead is named only when all of it fits.
    const counts = scenes[scene].counts, ready = calm.matches || t - since > RISE + WAVE * .8, most = innerWidth < 760 ? 1 : 3, ties = lead.filter(Boolean).length;
    let show = counts.length && ready ? counts.map((n, i) => [n, i]).filter(([n]) => n).sort((p, q) => q[0] - p[0]) : [];
    show = ties > most ? [] : show.filter(([n], at) => at < most && (at < ties || n > (show[most]?.[0] ?? 0)));
    const boxes = [];
    tags.forEach((tag, n) => {
      tag.hidden = !show[n] || n > 0 && !boxes.length; if (tag.hidden) return; // No runner-up without the leader.
      const [count, i] = show[n], [x, y] = spot(areas[i][1], areas[i][2], size[i]), name = `${areas[i][0]} ${count.toLocaleString()}`, top = lead[i];
      if (tag.textContent !== name) { tag.textContent = name; tag.classList.toggle('first', top); tag.wide = tag.offsetWidth; }
      const half = tag.wide / 2, at = Math.min(w - half - 12, Math.max(half + 12, x)); let foot = y - 40;
      for (let tries = 0; tries < 3; tries++) for (const [bx, by, bh] of boxes) if (Math.abs(bx - at) < bh + half + 8 && Math.abs(by - foot) < 42) foot = by - 42;
      if (text.some(([a, b, c, d]) => at - half < c + 10 && at + half > a - 10 && foot - 36 < d + 6 && foot > b - 6)) { tag.hidden = true; return; } // Never over the page's own words.
      boxes.push([at, foot, half]);
      ink.strokeStyle = ink.fillStyle = top ? '#ffe2a6' : '#a9ece4'; ink.lineWidth = 1.5; ink.beginPath(); ink.moveTo(x, y); ink.lineTo(x, foot); ink.stroke();
      ink.beginPath(); ink.arc(x, y, 3.5, 0, 7); ink.fill();
      tag.style.transform = `translate(${Math.round(at)}px,${Math.round(foot)}px) translate(-50%,-100%)`;
    });
  }
  const words = () => { const s = scenes[scene]; say.textContent = s.line; say.href = s.link; note.textContent = s.note; tabs.forEach((b, i) => b.setAttribute('aria-pressed', i === scene)); };
  const turn = to => { settle(clock); from = now.slice(); litFrom = lit; scene = to; since = clock; words(); };
  const tick = at => {
    frame = 0; const gap = last ? Math.min(60, at - last) : 16; last = at; clock += gap; if (playing) turned += gap; lean2 += (aim - lean2) * .06;
    if (playing && !chosen && clock - since > HOLD) turn((scene + 1) % scenes.length);
    // Full rate while columns move, half between moves. A slow device gets thicker layers.
    slow = gap > 30 ? slow + 1 : Math.max(0, slow - .5); if (slow > 24 && coarse < 3) { coarse *= 1.5; slow = 0; }
    skip = clock - since > RISE + WAVE + 100 && !skip; if (!skip) draw();
    run();
  };
  const run = () => { if (!frame && seen && !document.hidden && !calm.matches && (playing || clock - since < RISE + WAVE + 200)) frame = requestAnimationFrame(tick); if (!frame) last = 0; };
  const wake = () => { if (!frame) last = 0; run(); };
  const label = () => { stop.dataset.on = playing ? '' : 'off'; stop.setAttribute('aria-label', playing ? 'Pause the picture' : 'Play the picture'); };
  tabs.forEach((b, i) => b.addEventListener('click', () => { chosen = true; turn(i); calm.matches ? draw() : wake(); }));
  stop.addEventListener('click', () => { playing = !playing; if (playing) { chosen = false; since = Math.min(since, clock - RISE - WAVE); } label(); wake(); });
  box.closest('.opening').addEventListener('pointermove', e => { if (e.pointerType === 'mouse') aim = (e.clientX / innerWidth - .5) * 2; });
  document.addEventListener('visibilitychange', wake);
  calm.addEventListener('change', () => { playing = !calm.matches; stop.hidden = calm.matches; label(); draw(); wake(); });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(box);
  new ResizeObserver(fit).observe(box);
  stop.hidden = calm.matches; label(); words(); fit(); box.classList.add('live'); bar.querySelector('.city-tabs').hidden = false; run();
})();
