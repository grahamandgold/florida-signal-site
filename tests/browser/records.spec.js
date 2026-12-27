const { test, expect } = require('./fixtures');
test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build');

const R = require('../../assets/site-20261129/research-data.js');
// Made-up rows in the shape the public records service returns.
const rows = Array.from({ length: 8 }, (_, i) => ({ permit_number: `BLD-GEN-2612000${i}`, permit_type: 'New Construction Permit', address: `${100 + i} TEST ST`, applied_date: `2026-12-${String(20 - i).padStart(2, '0')}`, status: 'In Review', description: i ? '' : 'JANE EXAMPLE NEW HOUSE', lat: 26.13, lon: -80.13 }));
const serve = page => page.route('**/rest/v1/permits?select=permit_number%2Cpermit_type**', r => r.fulfill({ json: rows }));

for (const width of [1280, 390]) {
  test('a count opens its five newest filings and keeps applications apart from addresses at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await serve(page);
    await page.goto('/research/#neighborhoods');
    const file = R.check(await page.evaluate(() => fetch('/assets/site-20261129/research-data.json').then(r => r.json()))), span = R.window(file, 90), city = R.tally(file, 'build', span.start, span.end);
    await page.locator('#ra-open').click();
    const box = page.locator('dialog.rec');
    await expect(box).toBeVisible();
    await expect(box.locator('.rec-count')).toHaveText(`${city.applications} applications at ${city.addresses} addresses`);
    await expect(box.locator('.rec-head')).toContainText(R.dates(span.start, span.end));
    await expect(box.locator('.rec-list li')).toHaveCount(5);
    await expect(box).not.toContainText(/jane example/i); // City descriptions can open with a homeowner's name.
    await expect(box).not.toContainText(/My Signal|Pro\b/); // Nothing about membership while it's off.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await expect(page.locator('#ra-open')).toBeFocused();
  });
}

test('a service that does not answer is never shown as zero activity', async ({ page }) => {
  await page.route('**/rest/v1/permits?select=permit_number%2Cpermit_type**', r => r.fulfill({ status: 503, body: '' }));
  await page.goto('/research/#neighborhoods');
  await page.locator('#ra-open').click();
  await expect(page.locator('dialog.rec')).toContainText('This isn’t a report of zero activity');
});

test('counts the public records can’t list say so', async ({ page }) => {
  await page.goto('/research/#places');
  await page.locator('[data-finding="impact.mentions"] [data-records]').click();
  await expect(page.locator('dialog.rec')).toContainText('can’t list them here');
  await expect(page.locator('dialog.rec .rec-list')).toHaveCount(0);
});

test('a chosen neighborhood changes the headline, the findings, the map and the link, and the city comes back', async ({ page }) => {
  await page.goto('/research/#neighborhoods');
  const before = await page.locator('[data-finding="planning.vacant"] h3').textContent(), frame = await page.locator('#ra-map svg').getAttribute('viewBox');
  await page.locator('#ra-hood').fill('rio vis');
  await page.keyboard.press('Enter');
  await expect(page.locator('#ra-question')).toHaveText('New construction in Rio Vista');
  await expect(page.locator('#ra-city-line')).toBeVisible();
  await expect(page.locator('#ra-local-title')).toContainText('Rio Vista');
  for (const card of ['[data-finding="planning.vacant"]', '[data-finding="impact.mentions"]', '#ra-paired']) await expect(page.locator(card + ' h3')).toContainText('Rio Vista');
  expect(new URL(page.url()).searchParams.get('area')).toBe('Rio Vista');
  await page.locator('#ra-zoom').click();
  expect(await page.locator('#ra-map svg').getAttribute('viewBox')).not.toBe(frame);
  await page.locator('#ra-city').click();
  await expect(page.locator('#ra-question')).toHaveText('Where new construction is being proposed');
  await expect(page.locator('#ra-map svg')).toHaveAttribute('viewBox', frame);
  await expect(page.locator('[data-finding="planning.vacant"] h3')).toHaveText(before);
  expect(new URL(page.url()).searchParams.has('area')).toBe(false);
});

test('a reader picks the next market and the signup carries it', async ({ page }) => {
  await page.goto('/');
  const box = page.locator('[data-next-market]');
  await expect(box.locator('.next-choices button')).toHaveText(['Palm Beach', 'Miami-Dade', 'Southwest Florida', 'Tampa Bay', 'Orlando', 'Jacksonville']);
  await box.getByRole('button', { name: 'Tampa Bay' }).click();
  await expect(box.getByRole('button', { name: 'Tampa Bay' })).toHaveAttribute('aria-pressed', 'true');
  await expect(box.locator('.next-said')).toContainText('a vote for Tampa Bay');
  await box.getByRole('button', { name: 'Get the free newsletter' }).click();
  await expect(page.locator('#signup-dialog')).toBeVisible();
  await expect(page.locator('#signup-next')).toHaveValue('tampa-bay');
});
