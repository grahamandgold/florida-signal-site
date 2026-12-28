const { test, expect } = require('./fixtures');
// The Intelligence opening: choose a view, and the city, the finding and the links follow.
test.beforeEach(() => test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build'));
const open = async page => { await page.goto('/research/'); await expect(page.locator('.city')).toHaveClass(/live/); };

test('each view shows its own finding, and nothing below moves', async ({ page }) => {
  await open(page);
  const made = await (await page.request.get(await page.locator('.city').getAttribute('data-model'))).json();
  const tabs = page.locator('.city-tabs button');
  await expect(tabs).toHaveCount(made.scenes.length);
  const height = () => page.locator('main .opening').evaluate(e => e.offsetHeight), first = await height();
  for (const [i, scene] of made.scenes.entries()) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.city-say a')).toHaveText(scene.line);
    await expect(page.locator('.city-say a')).toHaveAttribute('href', scene.link);
    expect(await height()).toBe(first);
    await expect(page.locator('#ra-view')).toHaveValue(scene.key);
    await expect(page.locator('#ra-also a').first()).toBeVisible({visible: scene.key !== 'all'});
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('a chosen view is the same one on the homepage, and a link can carry it', async ({ page }) => {
  await open(page);
  await page.waitForFunction(() => document.querySelector('#ra-professions button'));
  await page.getByRole('group', { name: 'Choose your view' }).getByRole('button', { name: 'Commercial brokers' }).click();
  await page.goto('/');
  await expect(page.locator('#fy-tab-brokers')).toHaveAttribute('aria-selected', 'true');
  await page.locator('#fy-tab-contractors').click();
  await open(page);
  await expect(page.locator('.city-tabs [value=contractors]')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/research/?view=design#overview');
  await expect(page.locator('.city-tabs [value=design]')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(6200); // A choice stops the turning.
  await expect(page.locator('.city-tabs [value=design]')).toHaveAttribute('aria-pressed', 'true');
});

test('it can be paused, and stays paused', async ({ page }) => {
  await open(page);
  const stop = page.locator('.city-stop'), at = () => page.locator('.city-tabs [aria-pressed=true]').textContent();
  await expect(stop).toHaveAccessibleName('Pause the picture');
  await stop.click();
  await expect(stop).toHaveAccessibleName('Play the picture');
  const now = await at(); await page.waitForTimeout(6200);
  expect(await at()).toBe(now);
});

test('with reduced motion it holds still and the buttons still work', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await expect(page.locator('.city-stop')).toBeHidden();
  const tabs = page.locator('.city-tabs button');
  await tabs.nth(2).click();
  await expect(tabs.nth(2)).toHaveAttribute('aria-pressed', 'true');
  const shot = () => page.locator('.city canvas').evaluate(c => c.toDataURL().length), one = await shot();
  await page.waitForTimeout(400); expect(await shot()).toBe(one);
});

test('without its data the still picture and first caption remain', async ({ page }) => {
  await page.route('**/snapshots/city.json', r => r.abort());
  await page.goto('/research/');
  await expect(page.locator('.city img')).toBeVisible();
  await expect(page.locator('.city-views')).toBeHidden();
  await expect(page.locator('.city-say a')).not.toHaveText('');
});
