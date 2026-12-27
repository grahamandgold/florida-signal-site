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
