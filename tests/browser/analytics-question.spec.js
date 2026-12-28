const { test, expect } = require('./fixtures');
// Visits are counted by default. Readers in Europe and the Pacific time zone are asked first. A no is always kept.
test.use({ newReader: true });

const ORIGIN = 'https://thefloridasignal.com';
const open = async (page, baseURL, path = '/') => {
  const sent = [];
  page.on('request', r => { if (/google-analytics|googletagmanager|\/api\/events/.test(r.url())) sent.push(r.url()); });
  await page.route(ORIGIN + '/**', async route => {
    const url = new URL(route.request().url()), local = await page.request.get(baseURL + url.pathname);
    await route.fulfill({ status: local.status(), contentType: local.headers()['content-type'], body: await local.body() });
  });
  await page.goto(ORIGIN + path);
  return sent;
};
const question = page => page.getByRole('region', { name: 'Website analytics', exact: true });
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
const views = page => page.evaluate(() => (window.dataLayer || []).map(a => Array.from(a)).filter(a => a[1] === 'page_view').length);
const settle = page => page.waitForTimeout(1800);

test.beforeEach(() => test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build'));

test.describe('a reader in Florida', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('is counted once per page, without a question', async ({ page, baseURL }) => {
    const sent = await open(page, baseURL);
    await expect.poll(() => sent.some(u => u.includes('G-RZD8DE7F8R'))).toBe(true);
    expect(await views(page)).toBe(1);
    await settle(page);
    await expect(question(page)).toBeHidden();
    await page.goto(ORIGIN + '/news/');
    expect(await views(page)).toBe(1);
  });

  test('can turn counting off in the footer, and it stays off', async ({ page, baseURL }) => {
    const sent = await open(page, baseURL, '/about/');
    await press(page, 'Analytics choices');
    await press(page, 'Only essential');
    await page.waitForFunction(() => !window.dataLayer);
    sent.length = 0;
    await page.goto(ORIGIN + '/');
    await settle(page);
    expect(sent).toEqual([]);
    expect(await views(page)).toBe(0);
  });

  test('stays uncounted after closing the earlier notice', async ({ page, baseURL }) => {
    await page.addInitScript(() => localStorage.setItem('florida-signal-analytics-asked-v1', '1798488000000'));
    const sent = await open(page, baseURL);
    await settle(page);
    expect(sent).toEqual([]);
    await expect(question(page)).toBeHidden();
  });

  test('stays uncounted when the browser sends Global Privacy Control', async ({ page, baseURL }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
    const sent = await open(page, baseURL);
    await settle(page);
    expect(sent).toEqual([]);
    await expect(question(page)).toBeHidden();
  });

  test('is never counted on What’s nearby', async ({ page, baseURL }) => {
    const sent = await open(page, baseURL, '/nearby/');
    await settle(page);
    expect(sent).toEqual([]);
    await expect(question(page)).toHaveCount(0);
  });
});

for (const zone of ['Europe/Paris', 'America/Los_Angeles']) test.describe('a reader in ' + zone, () => {
  test.use({ timezoneId: zone });

  test('is asked first, and counted only after a yes', async ({ page, baseURL }) => {
    const sent = await open(page, baseURL);
    await expect(question(page)).toBeVisible();
    await expect(page.locator('body')).toBeFocused();
    expect(sent).toEqual([]);
    const [yes, no] = await Promise.all(['Allow analytics', 'Only essential'].map(name => page.getByRole('button', { name, exact: true }).boundingBox()));
    expect([Math.round(yes.width), Math.round(yes.height)]).toEqual([Math.round(no.width), Math.round(no.height)]);
    await press(page, 'Allow analytics');
    await expect(question(page)).toBeHidden();
    await expect.poll(() => sent.some(u => u.includes('G-RZD8DE7F8R'))).toBe(true);
    expect(await views(page)).toBe(1);
  });

  for (const answer of ['Only essential', 'Close analytics choices']) test(`"${answer}" keeps analytics off and isn't asked again`, async ({ page, baseURL }) => {
    const sent = await open(page, baseURL, '/about/');
    await expect(question(page)).toBeVisible();
    await press(page, answer);
    await page.goto(ORIGIN + '/');
    await settle(page);
    await expect(question(page)).toBeHidden();
    expect(sent).toEqual([]);
  });
});

test.describe('the question', () => {
  test.use({ timezoneId: 'Europe/London' });
  test('waits while someone is typing, and fits a small phone', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await open(page, baseURL, '/newsletters/');
    await page.locator('main input[type=email]').first().focus();
    await settle(page);
    await expect(question(page)).toBeHidden();
    await page.evaluate(() => document.activeElement.blur());
    await expect(question(page)).toBeVisible();
    const box = await question(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(box.height).toBeLessThan(330);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});
