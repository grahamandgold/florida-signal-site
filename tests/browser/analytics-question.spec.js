const { test, expect } = require('./fixtures');
// A new reader is asked once whether to allow analytics. Nothing is measured until they say yes.
test.use({ newReader: true });

const open = async (page, baseURL, path = '/') => {
  await page.route('https://thefloridasignal.com/**', async route => {
    const url = new URL(route.request().url()), local = await page.request.get(baseURL + url.pathname);
    await route.fulfill({ status: local.status(), contentType: local.headers()['content-type'], body: await local.body() });
  });
  await page.goto('https://thefloridasignal.com' + path);
};
const question = page => page.getByRole('region', { name: 'Website analytics', exact: true });
const measured = page => page.evaluate(() => !!window.dataLayer);

test.beforeEach(() => test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build'));

test('the question appears by itself, sends nothing first and starts counting on yes', async ({ page, baseURL }) => {
  const sent = [];
  page.on('request', r => { if (/google-analytics|googletagmanager|\/api\/events/.test(r.url())) sent.push(r.url()); });
  await open(page, baseURL);
  await expect(question(page)).toBeVisible();
  await expect(page.locator('body')).toBeFocused();
  expect(sent).toEqual([]);
  expect(await measured(page)).toBe(false);
  const [yes, no] = await Promise.all(['Allow analytics', 'Only essential'].map(name => page.getByRole('button', { name, exact: true }).boundingBox()));
  expect([Math.round(yes.width), Math.round(yes.height)]).toEqual([Math.round(no.width), Math.round(no.height)]);
  await page.getByRole('button', { name: 'Allow analytics', exact: true }).click();
  await expect(question(page)).toBeHidden();
  await expect.poll(() => sent.some(u => u.includes('G-RZD8DE7F8R'))).toBe(true);
  const views = await page.evaluate(() => window.dataLayer.map(a => Array.from(a)).filter(a => a[1] === 'page_view').length);
  expect(views).toBe(1);
  await page.goto('https://thefloridasignal.com/news/');
  await page.waitForTimeout(1800);
  await expect(question(page)).toBeHidden();
  expect(await measured(page)).toBe(true);
});

for (const [name, answer] of [['Only essential', p => p.getByRole('button', { name: 'Only essential', exact: true }).click()], ['closing it', p => p.getByRole('button', { name: 'Close analytics choices' }).click()]]) {
  test(`${name} keeps analytics off and isn't asked again`, async ({ page, baseURL }) => {
    await open(page, baseURL, '/about/');
    await expect(question(page)).toBeVisible();
    await answer(page);
    await page.goto('https://thefloridasignal.com/');
    await page.waitForTimeout(1800);
    await expect(question(page)).toBeHidden();
    expect(await measured(page)).toBe(false);
  });
}

test('it waits while someone is typing, and fits a small phone', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, baseURL, '/newsletters/');
  await page.locator('main input[type=email]').first().focus();
  await page.waitForTimeout(1800);
  await expect(question(page)).toBeHidden();
  await page.evaluate(() => document.activeElement.blur());
  await expect(question(page)).toBeVisible();
  const box = await question(page).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(box.height).toBeLessThan(330);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('What’s nearby never asks and never measures', async ({ page, baseURL }) => {
  await open(page, baseURL, '/nearby/');
  await page.waitForTimeout(1800);
  await expect(question(page)).toHaveCount(0);
  expect(await measured(page)).toBe(false);
});
