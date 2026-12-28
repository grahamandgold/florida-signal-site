/* Homepage: the meetings ticker, and counts that leave once they're out of date. */
(() => {
  'use strict';
  const Now = window.FloridaSignalNow, DAY = 86400000;
  const today = now => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const age = () => { for (const n of document.querySelectorAll('.changed[data-until],.sponsor[data-until]')) n.hidden = n.dataset.until < today(Date.now()); };
  age(); setInterval(age, 60000);

  const box = document.querySelector('[data-ticker]');
  if (!box) return;
  const items = [...box.querySelectorAll('li')], go = box.querySelector('.tk-go'), pause = box.querySelector('[data-tk=pause]');
  const still = matchMedia('(prefers-reduced-motion:reduce)');
  // A meeting shows until it starts. One with a video stays up while it runs.
  function current(li, now) {
    const m = { starts_at: li.dataset.startsAt, verified_at: li.dataset.verifiedAt, date: li.dataset.date, status: 'scheduled', time_precision: 'minute' };
    return Now.upcoming([m], now, Number(li.dataset.validDays) * DAY).length === 1 || ('watch' in li.dataset && Now.running(m, now));
  }
  let shown = items[0], held = false, paused = still.matches;
  function show(li, turn) {
    for (const x of items) { x.hidden = x !== li; x.classList.toggle('turn', turn && x === li); }
    shown = li;
  }
  function refresh() {
    const live = items.filter(li => current(li, Date.now()));
    box.hidden = !live.length;
    go.hidden = live.length < 2;
    if (live.length && !live.includes(shown)) show(live[0], false);
    return live;
  }
  function step(by) {
    const live = refresh();
    if (live.length > 1) show(live[(live.indexOf(shown) + by + live.length) % live.length], true);
  }
  function mark() { pause.setAttribute('aria-pressed', String(paused)); pause.setAttribute('aria-label', paused ? 'Play the list' : 'Pause the list'); }
  box.querySelector('[data-tk=back]').addEventListener('click', () => step(-1));
  box.querySelector('[data-tk=next]').addEventListener('click', () => step(1));
  pause.addEventListener('click', () => { paused = !paused; mark(); });
  box.addEventListener('pointerenter', () => { held = true; }); box.addEventListener('pointerleave', () => { held = false; });
  box.addEventListener('focusin', () => { held = true; }); box.addEventListener('focusout', () => { held = false; });
  mark(); refresh();
  setInterval(() => { if (paused || held || document.hidden) refresh(); else step(1); }, 6000);
})();
