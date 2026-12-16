const { test, expect } = require('./fixtures');

// Only the local member-enabled artifact. No provider, live reader, mail or billing writes.
test.skip(process.env.READER_MEMBERS_ACTIVE !== 'true' ||
  !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.SITE_BASE_URL || ''), 'Local member preview only.');

for (const width of [390, 1440]) {
  test('save through sign-in, reopen a story, keep interests and sign out at ' + width, async ({ page, baseURL }) => {
    let signedIn = false, saved = [], interests = [];
    const unexpected = [];
    await page.setViewportSize({ width, height: width === 390 ? 844 : 945 });
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== baseURL) {
        if (url.pathname.startsWith('/api/member/')) unexpected.push(req.url());
        return route.abort();
      }
      if (!url.pathname.startsWith('/api/member/')) return route.fallback();
      const send = data => route.fulfill({ json: { csrf: 'local-only', ...data } });
      const action = req.method() + ' ' + url.pathname.slice('/api/member/'.length);
      if (action === 'GET session') return send({ authenticated: signedIn, preview: true });
      if (action === 'POST start') return send({ message: 'Preview code requested' });
      if (action === 'POST verify') {
        signedIn = true;
        return send({});
      }
      if (signedIn) {
        if (action === 'GET account') return send({
          email: 'reader@example.test', profile: { display_name: 'Reader' }, requires_terms: false,
          terms: [
            { kind: 'municipality', term_id: 'place', label: 'Fort Lauderdale' },
            { kind: 'topic', term_id: 'topic', label: 'Development' }
          ], interests, saved, newsletters: [], access: []
        });
        if (action === 'GET billing') return send({ message: 'No active paid subscription.' });
        if (action === 'GET archive') return send({ items: [] });
        if (action === 'POST saved') {
          const id = req.postDataJSON().entity_id;
          saved = [{ entity_id: id, url: '/news/' + id + '/', label: title }];
          return send({});
        }
        if (action === 'PUT interests') {
          interests = req.postDataJSON().changes.filter(c => c.selected).map(c => c.term_id);
          return send({});
        }
        if (action === 'POST logout') {
          signedIn = false;
          return send({});
        }
      }
      unexpected.push(action);
      return route.fulfill({ status: 400, json: { error: 'Unexpected request' } });
    });
    await page.goto('/news/');
    const link = page.locator('.story-list h3 a').first();
    const path = await link.getAttribute('href');
    const title = await link.innerText();
    await page.goto(path);
    await page.locator('.article-save a').click();
    await page.locator('#member-email').fill('reader@example.test');
    await page.locator('#email-submit').click();
    await page.locator('#member-code').fill('123456');
    await page.locator('#code-submit').click();
    await expect(page.locator('#member-saved a')).toHaveAttribute('href', path);
    await expect(page).toHaveURL(baseURL + '/my-signal/');
    await page.getByLabel('Fort Lauderdale', { exact: true }).check();
    await page.locator('#member-interests-form button').click();
    await expect(page.locator('#member-status')).toContainText('interests are saved');
    await page.reload();
    await expect(page.getByLabel('Fort Lauderdale', { exact: true })).toBeChecked();
    await expect(page.locator('#member-saved a')).toHaveAttribute('href', path);
    await expect(page.locator('#member-status')).toBeEmpty();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.READER_PREVIEW_SHOTS) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: process.env.READER_PREVIEW_SHOTS + '/saved-' + width + '.png' });
    }
    await page.locator('#member-saved a').click();
    await expect(page).toHaveURL(baseURL + path);
    await page.goto('/my-signal/');
    await expect(page.locator('#member-status')).toBeEmpty();
    await page.locator('#member-logout').click();
    await expect(page.locator('#account-panel')).toBeHidden();
    await expect(page.locator('#account-email')).toBeEmpty();
    await expect(page.locator('#member-saved')).toBeEmpty();
    await expect(page.locator('#member-email-form')).toBeVisible();
    expect(signedIn).toBe(false);
    expect(unexpected).toEqual([]);
  });
}
