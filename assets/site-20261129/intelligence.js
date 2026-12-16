(() => {
  const widget = document.getElementById('intelligence');
  if (!widget) return;
  const tabs = [...widget.querySelectorAll('[role=tab]')];
  const button = widget.querySelector('#ip-toggle');
  const content = widget.querySelector('#ip-content');
  let current = 0;
  function show(index, open = true) {
    current = index;
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === index ? 0 : -1;
      tab.setAttribute('aria-selected', String(open && i === index));
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !open || i !== index;
    });
    content.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Close preview  ×' : 'Preview reports →';
  }
  button.addEventListener('click', () => show(current, content.hidden));
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => show(index));
    tab.addEventListener('keydown', event => {
      const count = tabs.length;
      const next = {ArrowLeft:(index+count-1)%count, ArrowRight:(index+1)%count,
        Home:0, End:count-1}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      show(next);
      tabs[next].focus();
    });
  });
  widget.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !content.hidden) {
      show(current, false);
      button.focus();
    }
  });
  widget.dataset.ready = 'true';
})();
