const { test, expect } = require('./fixtures');
// Google Analytics stays off until a reader allows it, and then hears which button was used, never what was typed.
test('buttons and lookups are counted by name only, and only with permission', async ({ page, baseURL }) => {
  test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build');
  await page.route('https://thefloridasignal.com/**', async route => {
    const url = new URL(route.request().url()), local = await page.request.get(baseURL + url.pathname);
    await route.fulfill({ status: local.status(), contentType: local.headers()['content-type'], body: await local.body() });
  });
  await page.route(/googletagmanager|google-analytics|googleapis|google\.com|api\.thefloridasignal/, r => r.abort());
  await page.goto('https://thefloridasignal.com/');
  await expect(page.getByRole('button', { name: 'Allow analytics' })).toBeHidden();
  expect(await page.evaluate(() => window.dataLayer)).toBe(undefined);
  await page.evaluate(() => localStorage.setItem('florida-signal-analytics-consent-v1', JSON.stringify({ choice: 'granted', at: Date.now() })));
  await page.goto('https://thefloridasignal.com/');
  await page.evaluate(() => {
    for (const type of ['click', 'submit']) addEventListener(type, e => e.preventDefault()); // Stay on the page.
    const press = s => document.querySelector(s).click();
    press('.ed-head [data-call=header]'); press('[data-call=partner]'); press('.ed-panel a[href="/meetings/"]'); press('#site-brief a[href^="/site-brief/"]');
    const form = document.querySelector('form[data-property-form]'); form.querySelector('input').value = '1769 SW 29th Ave'; form.requestSubmit();
  });
  const sent = await page.evaluate(() => window.dataLayer.map(a => Array.from(a)).filter(a => a[0] === 'event' && a[1] !== 'intelligence_promo').map(a => [a[1], a[2].cta_name || a[2].tool_path || a[2].form_name || '']));
  expect(sent).toEqual([['page_view', ''], ['cta_click', 'header'], ['cta_click', 'partner'], ['tool_menu_click', '/meetings/'], ['site_brief_click', ''], ['property_lookup', 'homepage']]);
  expect(JSON.stringify(await page.evaluate(() => window.dataLayer.map(a => Array.from(a).slice(0, 3))))).not.toMatch(/1769|29th/);
});
