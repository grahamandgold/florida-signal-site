const { test, expect } = require('./fixtures');
// Every story and graphic can be passed on, and the picture that travels with a graphic is the graphic.
const finished = () => test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build');

test('a story has share buttons above and below it', async ({ page }) => {
  finished();
  await page.goto('/news/');
  await page.goto(await page.locator('a[href^="/news/fsa_"]').first().getAttribute('href'));
  const rows = page.locator('main article .share');
  await expect(rows).toHaveCount(2);
  const canonical = await page.locator('link[rel=canonical]').getAttribute('href');
  for (const net of ['x', 'facebook', 'linkedin', 'email']) {
    const link = rows.first().locator(`[data-net=${net}]`);
    await expect(link).toBeVisible();
    expect(decodeURIComponent(await link.getAttribute('href'))).toContain(canonical);
    const box = await link.boundingBox();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
  expect(await page.locator('script[src*="facebook"],script[src*="twitter"],script[src*="linkedin"],iframe[src*="facebook"]').count()).toBe(0);
});

test('Copy link copies the clean address and says so', async ({ page }) => {
  finished();
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t; } } }));
  await page.goto('/graphics/new-construction/');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.locator('.share-said')).toHaveText('Link copied');
  expect(await page.evaluate(() => window.copied)).toBe('https://thefloridasignal.com/graphics/new-construction/');
});

test('each graphic travels as its own picture and can be downloaded', async ({ page, request }) => {
  finished();
  await page.goto('/graphics/');
  await expect(page.locator('.graphic-list>li')).toHaveCount(3);
  for (const slug of ['permits-by-type', 'new-construction', 'activity-map']) {
    await page.goto(`/graphics/${slug}/`);
    await expect(page.locator('h1')).not.toHaveText('');
    const shown = await page.locator('.graphic-one img').getAttribute('src');
    expect((await request.get(shown)).status()).toBe(200);
    await expect(page.locator('[data-net=download]')).toHaveAttribute('href', shown);
    // Pictures are drawn at release time. Before that, a page shows the general card.
    if (!shown.includes('index-1200x630')) await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://thefloridasignal.com' + shown);
    await expect(page.locator('.graphic-say')).toContainText('Source: City of Fort Lauderdale permit records');
  }
});

test('sharing the neighborhood map passes on the view on screen', async ({ page }) => {
  finished();
  await page.goto('/research/?layer=demo&days=180#neighborhoods');
  await expect(page.locator('#ra-question')).toContainText(/demolition/i);
  const link = page.locator('.ra-rank .share [data-net=x]');
  await link.evaluate(a => a.addEventListener('click', e => e.preventDefault()));
  await link.click();
  const sent = new URL(await link.getAttribute('href'));
  expect(sent.searchParams.get('url')).toMatch(/layer=demo/);
  expect(sent.searchParams.get('text')).toMatch(/demolition/i);
});

test('a phone gets its own share sheet', async ({ browser, baseURL }) => {
  finished();
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.addInitScript(() => { localStorage.setItem('florida-signal-analytics-asked-v1', String(Date.now())); navigator.share = async d => { window.shared = d; }; });
  await page.goto('/graphics/activity-map/');
  await page.locator('.share [data-net=native]').click();
  expect(await page.evaluate(() => window.shared.url)).toBe('https://thefloridasignal.com/graphics/activity-map/');
  await context.close();
});

test('a share is counted by button and kind only, and only with permission', async ({ page, baseURL }) => {
  finished();
  await page.route('https://thefloridasignal.com/**', async route => {
    const url = new URL(route.request().url()), local = await page.request.get(baseURL + url.pathname);
    await route.fulfill({ status: local.status(), contentType: local.headers()['content-type'], body: await local.body() });
  });
  await page.route(/googletagmanager|google-analytics/, r => r.abort());
  await page.goto('https://thefloridasignal.com/graphics/activity-map/');
  await page.evaluate(() => localStorage.setItem('florida-signal-analytics-consent-v1', JSON.stringify({ choice: 'granted', at: Date.now() })));
  await page.reload();
  await page.evaluate(() => { addEventListener('click', e => e.preventDefault()); for (const n of ['linkedin', 'download']) document.querySelector(`.share [data-net=${n}]`).click(); });
  const sent = await page.evaluate(() => window.dataLayer.map(a => Array.from(a)).filter(a => a[1] === 'share').map(a => a[2]));
  expect(sent.map(e => [e.method, e.content_type])).toEqual([['linkedin', 'graphic'], ['download', 'graphic']]);
});
