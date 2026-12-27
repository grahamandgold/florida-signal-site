const { test, expect } = require('@playwright/test');
// Needs the built reader: the strip and the views are made from the day's records.
test.skip(!process.env.SITE_BASE_URL, 'built reader only');

test('each view opens its own map, finding and tools without an account, and is remembered here', async ({ page }) => {
  await page.goto('/');
  const box = page.locator('[data-foryou]'), tabs = box.getByRole('tab');
  await expect(tabs).toHaveCount(8);
  await expect(box.getByRole('tabpanel')).toHaveCount(1);
  for (const tab of await tabs.all()) {
    await tab.click();
    const panel = box.getByRole('tabpanel');
    await expect(panel).toHaveCount(1);
    await expect(panel.locator('h4')).not.toBeEmpty();
    await expect(panel.locator('.fy-tools a')).toHaveCount(3);
    await panel.locator('img').scrollIntoViewIfNeeded();
    await expect.poll(() => panel.locator('img').evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
    for (const href of await panel.locator('a').evaluateAll(l => l.map(a => a.getAttribute('href')))) expect(href).not.toMatch(/my-signal|undefined|None/);
  }
  await tabs.last().press('ArrowRight');
  await expect(tabs.first()).toBeFocused();
  await tabs.nth(2).click();
  await page.reload();
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
});

test('the strip counts down to the next meeting, points to the video while it runs, then moves on', async ({ page }) => {
  await page.goto('/meetings/calendar.json');
  const { meetings } = JSON.parse(await page.locator('body').innerText());
  const first = meetings.find(m => m.starts_at && m.watch_url);
  test.skip(!first, 'no streamed meeting is listed');
  const start = Date.parse(first.starts_at), strip = page.locator('[data-pulse-next]');
  for (const [at, words, live] of [[start - 40 * 60000, /in 40 min\./, false], [start + 60000, /Watch live\s+set to start at/, true]]) {
    await page.clock.setFixedTime(at);
    await page.goto('/');
    await expect(strip).toContainText(words);
    await expect(strip).toContainText(first.government + ' ' + first.title);
    await expect(strip).toHaveAttribute('href', live ? first.watch_url : '/meetings/');
  }
  await page.clock.setFixedTime(start + 5 * 3600000);
  await page.goto('/');
  await expect(strip).not.toContainText('Watch live');
  // Long after the last rebuild, no count or date is left to look current.
  await page.clock.setFixedTime(start + 300 * 86400000);
  await page.goto('/');
  await expect(page.locator('.pulse')).toBeHidden();
});

test('the strip stays slim and the lead headline stays on the first phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  expect((await page.locator('.pulse').boundingBox()).height).toBeLessThan(74);
  expect((await page.locator('.ed-lead h2').boundingBox()).y).toBeLessThan(640);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('the homepage property search opens that property, and a near match always says so', async ({ page }) => {
  const reply = (route, features) => route.fulfill({ json: { type: 'FeatureCollection', features } });
  const lot = n => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-80.115, 25.99], [-80.114, 25.99], [-80.114, 25.991], [-80.115, 25.991], [-80.115, 25.99]]] }, properties: { FOLIO: '514223170010', SITUS_STREET_NUMBER: n, SITUS_STREET_DIRECTION: 'S', SITUS_STREET_NAME: 'OCEAN', SITUS_STREET_TYPE: 'DR', SITUS_ZIP_CODE: '33019' } });
  await page.route('**/PARCEL_POLY_BCPA_TAXROLL/**', route => { const w = new URL(route.request().url()).searchParams.get('where'); return reply(route, w.includes("NUMBER='3535'") ? [] : [lot('3555')]); });
  await page.route('**/Florida_Statewide_Cadastral/**', route => route.fulfill({ json: { features: [] } }));
  await page.route(/arcgis\.com\/tiles|tile\.openstreetmap/, route => route.abort());
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.goto('/');
  await page.getByLabel('Explore a Broward County property').fill('3555 S Ocean Dr');
  await page.locator('[data-property-form] button').click();
  await expect(page.locator('#ra-place')).toHaveText('3555 S Ocean Drive');
  await expect(page.locator('#ra-approx')).toBeHidden();
  await expect(page).toHaveURL(/\?parcel=514223170010#parcel$/); // The address doesn't stay in the link.
  await page.goto('/research/?address=3535+S+Ocean+Dr#parcel');
  await expect(page.locator('#ra-hits')).toContainText('No exact match for 3535 S Ocean Dr');
  await expect(page.locator('#ra-place')).toHaveText('Broward County');
  await page.locator('#ra-hits button').click();
  await expect(page.locator('#ra-approx')).toContainText('Nearest match, not exact');
  await expect(page.locator('#ra-approx')).toContainText('3535 S Ocean Dr');
});

test('the member platform stays off: no entry, no registration and no save buttons', async ({ page }) => {
  test.skip(process.env.READER_MEMBERS_ACTIVE === 'true', 'the member platform is on');
  await page.goto('/research/#parcel');
  for (const slot of await page.locator('[data-member-actions]').all()) { await expect(slot).toBeHidden(); await expect(slot).toBeEmpty(); }
  await expect(page.locator('script[src*="signal.js"], [data-member-do], .ms-invite')).toHaveCount(0);
  await expect(page.locator('.ed-account, a[href^="/my-signal"]')).toHaveCount(0);
});
