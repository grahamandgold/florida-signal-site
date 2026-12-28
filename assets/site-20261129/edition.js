(() => {
  // An unlisted reader, not an authorization check. Only Home links change
  // in tabs that have visited the preview. Opening / always shows the cover.
  if (document.body.hasAttribute('data-cover-active')) {
    let inPreview = document.body.hasAttribute('data-reader-preview');
    try {
      if (inPreview) sessionStorage.setItem('fs-reader-preview','yes');
      else inPreview = sessionStorage.getItem('fs-reader-preview') === 'yes';
    } catch { /* Storage can be disabled. The direct address still works. */ }
    if (inPreview) {
      for (const link of document.querySelectorAll('a[href="/"]')) link.href='/preview/';
    }
  }
  const menu = document.querySelector('#ed-menu');
  const toggle = document.querySelector('.ed-open');
  toggle.addEventListener('click', () => {
    menu.showModal();
    toggle.setAttribute('aria-expanded','true');
    menu.querySelector('.ed-close').focus();
  });
  menu.addEventListener('close', () => toggle.setAttribute('aria-expanded','false'));
  menu.addEventListener('click', e => {
    if (e.target.closest('a, .ed-close')) menu.close();
  }, true);
  // Google's own Street View viewer, over a county aerial that stays if Google doesn't load.
  // It ignores the pointer until the reader asks to look around, so it never traps scrolling.
  for (const box of document.querySelectorAll('.street[data-street]')) {
    const photo = box.dataset.streetPhoto, auto = 'streetAuto' in box.dataset && !photo, button = document.createElement('button');
    let frame;
    // The line under the picture names whoever made the picture on show.
    const credit = () => { const line = box.parentElement.querySelector('.credit'); if (line && box.dataset.streetCredit) line.textContent = box.dataset.streetCredit; };
    function load() {
      if (frame) return;
      frame = document.createElement('iframe');
      frame.title = box.dataset.streetTitle; frame.allowFullscreen = true; frame.tabIndex = -1;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.addEventListener('load', () => { box.dataset.live = ''; credit(); if (auto && !('free' in box.dataset)) button.textContent = 'Look around'; }, { once: true });
      frame.src = box.dataset.street; box.append(frame, button);
    }
    // With the site's own Google key, the still photo comes without controls or an address. If it fails, the aerial stays.
    if (photo) {
      const still = new Image(1280, 752);
      still.className = 'street-photo'; still.alt = ''; still.referrerPolicy = 'strict-origin-when-cross-origin';
      still.addEventListener('load', () => {
        box.dataset.photo = '';
        credit();
      }, { once: true });
      still.src = photo; box.append(still);
    }
    button.type = 'button'; button.className = 'street-button'; button.textContent = photo ? 'Look around' : 'See it from the street';
    button.addEventListener('click', () => {
      load();
      if (box.toggleAttribute('data-free')) { button.textContent = 'Done'; frame.tabIndex = 0; } else { button.textContent = 'Look around'; frame.tabIndex = -1; }
    });
    box.append(button);
    if (auto && !navigator.connection?.saveData) {
      const later = () => (window.requestIdleCallback || setTimeout)(load, { timeout: 2500 });
      document.readyState === 'complete' ? later() : addEventListener('load', later, { once: true });
    }
  }
  const drop = document.querySelector('.ed-drop');
  if (drop) {
    const label = drop.querySelector('summary');
    document.addEventListener('click', e => { if (drop.open && (!drop.contains(e.target) || e.target.closest('.ed-panel a'))) drop.open = false; });
    drop.addEventListener('keydown', e => { if (e.key === 'Escape' && drop.open) { drop.open = false; label.focus(); } });
    // A mouse resting on Intelligence shows the tools. A click on the arrow keeps them open. Touch and keyboard use the arrow.
    const split = drop.closest('.ed-split');
    let timer, hovering = false;
    const after = (ms, run) => { clearTimeout(timer); timer = setTimeout(run, ms); };
    split.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') after(140, () => { if (!drop.open) { hovering = true; drop.open = true; } }); });
    split.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') after(280, () => { if (hovering && !drop.contains(document.activeElement)) drop.open = false; }); });
    label.addEventListener('click', e => { clearTimeout(timer); if (hovering && drop.open) { e.preventDefault(); hovering = false; } });
    drop.addEventListener('toggle', () => { if (!drop.open) hovering = false; });
    drop.addEventListener('focusout', e => { if (e.relatedTarget && !drop.contains(e.relatedTarget)) drop.open = false; });
  }
  const place = document.getElementById('ed-location');
  if (place) {
    const bar = place.closest('.ed-places');
    const status = bar.querySelector('[role=status]');
    const cards = Array.from(document.querySelectorAll('main .story-list article'));
    function showPlace() {
      const key = new URL(location.href).searchParams.get('place') || '';
      place.value = [...place.options].some(option => option.value === key) ? key : '';
      let total = 0;
      for (const card of cards) {
        const field = place.value.includes('/') ? card.dataset.places : card.dataset.market;
        card.hidden = !!place.value && !(field || '').split(' ').includes(place.value);
        if (!card.hidden) total++;
      }
      status.textContent = total === 1 ? '1 story' : total + ' stories';
      bar.hidden = false;
    }
    place.addEventListener('change', () => {
      const url = new URL(location.href);
      if (place.value) url.searchParams.set('place', place.value);
      else url.searchParams.delete('place');
      history.pushState(null, '', url);
      showPlace();
    });
    window.addEventListener('popstate', showPlace);
    showPlace();
  }
})();
