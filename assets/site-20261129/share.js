/* Share buttons. The network links work without this file. It adds the phone's own share sheet and Copy link. */
(() => {
  'use strict';
  const rows = [...document.querySelectorAll('.share')];
  // A view that changes as the reader works, such as the neighborhood map, shares what is on screen.
  const link = row => { const live = row.dataset.from && document.querySelector(row.dataset.from); return live?.href || row.dataset.url; };
  const heading = row => (row.dataset.heading && document.querySelector(row.dataset.heading)?.textContent.trim()) || row.dataset.title;
  for (const row of rows) {
    const said = row.querySelector('.share-said'), copy = row.querySelector('[data-net=copy]'), sheet = row.querySelector('[data-net=native]');
    if (navigator.clipboard && copy) copy.hidden = false;
    if (navigator.share && matchMedia('(pointer:coarse)').matches) { sheet.hidden = false; row.dataset.sheet = ''; }
    copy?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(link(row)); said.textContent = 'Link copied'; } catch (_) { said.textContent = 'Couldn’t copy. The link is in the address bar.'; }
      setTimeout(() => { said.textContent = ''; }, 4000);
    });
    sheet.addEventListener('click', () => { navigator.share({ title: heading(row), url: link(row) }).catch(() => {}); });
    if (row.dataset.from) row.addEventListener('click', e => {
      const a = e.target.closest('a[data-net]'); if (!a || a.dataset.net === 'download') return;
      const url = encodeURIComponent(link(row)), words = encodeURIComponent(heading(row));
      a.href = { x: `https://x.com/intent/post?text=${words}&url=${url}`, facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
        linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${url}`, email: `mailto:?subject=${words}&body=${words}%0A%0A${url}` }[a.dataset.net];
    });
  }
})();
