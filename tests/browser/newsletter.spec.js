const { test, expect, readerHome } = require('./fixtures');
const synced = { ok: true, existing: false, delivery: 'synced', mailchimp_synced: true };
const dialog = page => page.getByRole('dialog', { name: 'Get The Broward Lede' });
const start = page => page.locator('#newsletters [data-lede-form]');
async function begin(page, email = 'reader@example.com') {
  await start(page).getByLabel('Email address').fill(email);
  await start(page).getByRole('button', { name: 'Get the free newsletter' }).click();
  await expect(dialog(page)).toBeVisible();
}
async function finish(page) {
  await dialog(page).getByLabel('ZIP code').fill('33301');
  await dialog(page).getByRole('button', { name: 'Get the free newsletter' }).click();
}

test.describe('The Broward Lede signup', () => {
  test('carries the email into the signup, then asks for the ZIP code before saving', async ({ page }) => {
    let posted = null;
    await page.route('**/api/subscribe', async r => { posted = r.request().postDataJSON(); await r.fulfill({ json: synced }); });
    await page.goto(readerHome);
    await begin(page);
    await expect(dialog(page).getByLabel('ZIP code')).toBeFocused();
    expect(posted).toBeNull();
    await finish(page);
    await expect(page.locator('#signup-status')).toContainText('Your signup is saved.');
    expect(posted).toMatchObject({ email: 'reader@example.com', zip: '33301', cities: ['fort-lauderdale'] });
    expect(posted.interests.length).toBeGreaterThan(0);
  });
  test('an invalid email never opens the signup or reaches the service', async ({ page }) => {
    let calls = 0; await page.route('**/api/subscribe', r => { calls++; return r.fulfill({ json: synced }); });
    await page.goto(readerHome);
    await start(page).getByLabel('Email address').fill('not-an-email');
    await start(page).getByRole('button', { name: 'Get the free newsletter' }).click();
    await expect(dialog(page)).toBeHidden();
    expect(calls).toBe(0);
  });
  test('keeps campaign attribution and leaves contacts out of analytics', async ({ page }) => {
    let posted = null;
    await page.addInitScript(() => { window.__events = []; document.addEventListener('fs-analytics', e => window.__events.push(e.detail)); });
    await page.route('**/api/subscribe', async r => { posted = r.request().postDataJSON(); await r.fulfill({ json: synced }); });
    await page.goto(readerHome + '?utm_source=linkedin&utm_medium=profile&utm_campaign=founding');
    await page.getByRole('button', { name: 'Analytics choices', exact: true }).click();
    await page.getByRole('button', { name: 'Allow analytics', exact: true }).click();
    await begin(page); await finish(page);
    await expect(page.locator('#signup-status')).toContainText('Your signup is saved.');
    expect(JSON.stringify(posted)).toContain('linkedin');
    expect(JSON.stringify(await page.evaluate(() => window.__events))).not.toMatch(/reader@example|33301/);
  });
  for (const delivery of ['pending', 'local_only']) test(`${delivery} capture is not described as delivered`, async ({ page }) => {
    await page.route('**/api/subscribe', r => r.fulfill({ json: { ok: true, delivery, mailchimp_synced: false } }));
    await page.goto(readerHome); await begin(page); await finish(page);
    await expect(page.locator('#signup-status')).toContainText('Email delivery is still being confirmed.');
  });
  test('a service failure keeps what was typed and allows a retry', async ({ page }) => {
    let fail = true;
    await page.route('**/api/subscribe', r => fail ? r.fulfill({ status: 503, json: { ok: false } }) : r.fulfill({ json: synced }));
    await page.goto(readerHome); await begin(page); await finish(page);
    await expect(page.locator('#signup-status')).toContainText('temporarily unavailable');
    await expect(dialog(page).getByLabel('ZIP code')).toHaveValue('33301');
    fail = false;
    await dialog(page).getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('#signup-status')).toContainText('Your signup is saved.');
  });
  test('needs one topic and keeps the spam trap away from the keyboard', async ({ page }) => {
    let calls = 0; await page.route('**/api/subscribe', r => { calls++; return r.fulfill({ json: synced }); });
    await page.goto(readerHome); await begin(page);
    await page.getByText('Topics (choose at least one)').click();
    for (const box of await page.locator('input[name=topic]').all()) await box.uncheck();
    await finish(page);
    await expect(page.locator('#signup-status')).toContainText('Choose at least one topic');
    expect(calls).toBe(0);
    await expect(page.locator('#company_website')).toHaveAttribute('tabindex', '-1');
    await expect(page.locator('.hp-field')).toHaveAttribute('aria-hidden', 'true');
  });
  test('works from the keyboard and returns focus after Escape', async ({ page }) => {
    await page.goto(readerHome);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await start(page).getByLabel('Email address').fill('reader@example.com');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(start(page).getByRole('button', { name: 'Get the free newsletter' })).toBeFocused();
  });
  test('fits a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(readerHome); await begin(page);
    const box = await dialog(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    await dialog(page).getByRole('button', { name: 'Get the free newsletter' }).scrollIntoViewIfNeeded();
    await expect(dialog(page).getByRole('button', { name: 'Get the free newsletter' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

test('the newsletter page has the same signup and says which reports are not on sale', async ({ page }) => {
  await page.goto('/newsletters/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The Broward Lede');
  await page.locator('[data-lede-form]').getByLabel('Email address').fill('reader@example.com');
  await page.locator('[data-lede-form]').getByRole('button', { name: 'Get the free newsletter' }).click();
  await expect(dialog(page).getByLabel('ZIP code')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('main')).toContainText('Pre-Application Watch');
  await expect(page.locator('main')).toContainText('Condo Watch');
  for (const link of await page.getByRole('link', { name: 'Join the interest list' }).all()) await expect(link).toHaveAttribute('href', /^mailto:desk@thefloridasignal\.com/);
});

test('homepage metadata points at the public address', async ({ page }) => {
  await page.goto(readerHome);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://thefloridasignal.com/');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /^https:\/\/thefloridasignal\.com\/assets\/site-20261129\/share\//);
  await expect(page.locator('footer')).toContainText('desk@thefloridasignal.com');
});

test('the privacy page covers the forms in use', async ({ page }) => {
  await page.goto('/privacy/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy');
  await expect(page.locator('main')).toContainText('We do not sell your personal information.');
  await expect(page.locator('main')).toContainText('Site Brief');
});
