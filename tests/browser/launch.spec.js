const { test, expect, readerHome } = require('./fixtures');

const ROWS = [
  { permit_number: 'BLD-GEN-26110537', address: '2001 N OCEAN BLVD', permit_type: 'Building', description: 'The Veu Soffit Structural Repairs', valuation: 1107666, applied_date: '2026-11-24T00:00:00', issued_date: null, contractor_name: 'PG RESTORATION COMPANY', status: 'Plan Set Submitted' },
  { permit_number: 'PLB-GEN-26110319', address: '2001  N OCEAN BLVD #801', permit_type: 'Plumbing', description: null, valuation: 899, applied_date: '2026-11-20T00:00:00', issued_date: '2026-12-15T00:00:00', contractor_name: null, status: 'Issued' }
];
const cors = { 'access-control-allow-origin': '*' };
const permits = (page, answer) => page.route('**/rest/v1/permits?*', r => answer(r, new URL(r.request().url()).searchParams));
async function ask(page, text) { await page.getByLabel('Search Fort Lauderdale building permits').fill(text); await page.getByRole('button', { name: 'Search permits', exact: true }).click(); }
const status = page => page.locator('#results-status');

test('permit results show every field and make a large value stand out', async ({ page }) => {
  await permits(page, r => r.fulfill({ headers: cors, json: ROWS }));
  await page.goto('/search/');
  await expect(status(page)).toBeEmpty();
  await ask(page, '2001 North Ocean Boulevard, Fort Lauderdale, FL 33305');
  await expect(page).toHaveURL(/\/search\/\?q=/);
  await expect(status(page).getByRole('heading')).toContainText('2 filings for 2001 N OCEAN BLVD');
  const [large, small] = [page.locator('.record-item').nth(0), page.locator('.record-item').nth(1)];
  for (const text of ['Nov. 24, 2026', 'BLD-GEN-26110537', 'Plan Set Submitted', 'No issue date in our copy', 'PG RESTORATION COMPANY', '$1,107,666', 'Declared value']) await expect(large).toContainText(text);
  await expect(small).toContainText('Dec. 15, 2026');
  await expect(small).toContainText('None listed');
  await expect(large.locator('.declared')).toHaveAttribute('data-value', 'major');
  await expect(small.locator('.declared')).toHaveAttribute('data-value', 'minor');
  await expect(large.getByRole('link', { name: 'See it on the map' })).toHaveAttribute('href', /permit=BLD-GEN-26110537/);
  await page.reload();
  await expect(page.locator('.record-item')).toHaveCount(2);
});

test('older filings load after the last row without repeating one', async ({ page }) => {
  const all = [...Array(30)].map((_, i) => ({ ...ROWS[0], permit_number: 'BLD-' + String(900 - i), applied_date: '2026-11-10T00:00:00' }));
  await permits(page, (r, q) => {
    const after = /permit_number\.lt\."([^"]+)"/.exec(q.get('or') || '')?.[1];
    return r.fulfill({ headers: cors, json: all.filter(x => !after || x.permit_number < after).slice(0, Number(q.get('limit'))) });
  });
  await page.goto('/search/?q=2001+N+Ocean+Blvd');
  await expect(page.locator('.record-item')).toHaveCount(24);
  await page.getByRole('button', { name: 'Load older filings' }).click();
  await expect(page.locator('.record-item')).toHaveCount(30);
  const numbers = await page.locator('.record-item').evaluateAll(items => items.map(n => n.dataset.permit));
  expect(new Set(numbers).size).toBe(30);
  expect(numbers).toEqual([...numbers].sort().reverse());
  await expect(page.getByRole('button', { name: 'Load older filings' })).toBeHidden();
});

test('no permits, no coverage and no service are three different answers', async ({ page }) => {
  let calls = 0, answer = r => r.fulfill({ headers: cors, json: [] });
  await permits(page, r => { calls++; return answer(r); });
  await page.goto('/search/');
  await ask(page, '9999 SE 13th St');
  await expect(status(page)).toHaveAttribute('data-state', 'none');
  await expect(status(page)).toContainText('No permits found for 9999 SE 13 ST');
  calls = 0;
  await ask(page, '4500 Hollywood Blvd, Hollywood, FL');
  await expect(status(page)).toHaveAttribute('data-state', 'outside');
  await expect(status(page)).toContainText('We don’t have permits for Hollywood yet');
  await expect(page.locator('#search-help').getByRole('link', { name: /Ask us to add Hollywood/ })).toHaveAttribute('href', /^mailto:desk@thefloridasignal\.com/);
  expect(calls, 'An address outside coverage is never sent').toBe(0);
  for (const text of ['   ', '2001', 'Ocean Blvd and Sunrise Blvd']) { await ask(page, text); await expect(status(page)).toHaveAttribute('data-state', /incomplete|clarify/); }
  expect(calls).toBe(0);
  answer = r => r.fulfill({ status: 500, headers: cors, json: { code: '57014' } });
  await ask(page, '2001 N Ocean Blvd');
  await expect(status(page)).toHaveAttribute('data-state', 'unavailable', { timeout: 15000 });
  await expect(status(page)).not.toContainText(/no permits/i);
  await expect(page.locator('.record-item')).toHaveCount(0);
  answer = r => r.fulfill({ headers: cors, json: ROWS });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.record-item')).toHaveCount(2);
});

test('a Site Brief request is checked, written as an email and never claimed as sent', async ({ page }) => {
  await page.addInitScript(() => { window.fsEvents = []; document.addEventListener('fs-track', e => window.fsEvents.push(e.detail)); });
  const posts = []; page.on('request', r => { if (r.method() === 'POST' && !/\/api\/events/.test(r.url())) posts.push(r.url()); });
  await page.goto('/site-brief/');
  await expect(page.locator('main')).toContainText('$495');
  await expect(page.locator('main')).not.toContainText(/\b\d+ (?:business )?(?:hours|days)\b|guarantee/i);
  const form = page.locator('#brief-form'), send = form.getByRole('button', { name: 'Write the email' });
  await send.click();
  await expect(form.locator('.field-error')).toHaveCount(5);
  await expect(form.getByLabel('Your name')).toBeFocused();
  await form.getByLabel('Your name').fill('Test Reader');
  await form.getByLabel('Email address').fill('not-an-email');
  await form.getByLabel('Property address').fill('2001 N Ocean Blvd');
  await form.getByLabel('City or town').fill('Fort Lauderdale');
  await form.getByLabel('What do you need to know?').fill('What has been filed & decided?\nAnything pending?');
  await send.click();
  await expect(form.locator('.field-error')).toHaveText('Check the email address.');
  await form.getByLabel('Email address').fill('reader@example.com');
  await send.click();
  await expect(page.locator('#brief-status')).toContainText('Nothing reaches us until you press send');
  const href = await page.getByRole('link', { name: 'Open the email again' }).getAttribute('href');
  const mail = new URL(href);
  expect(mail.pathname).toBe('desk@thefloridasignal.com');
  expect(mail.searchParams.get('subject')).toBe('Site Brief request: 2001 N Ocean Blvd');
  for (const text of ['Name: Test Reader', 'Email: reader@example.com', 'Property: 2001 N Ocean Blvd, Fort Lauderdale', 'What has been filed & decided?']) expect(mail.searchParams.get('body')).toContain(text);
  await expect(page.locator('#brief-status pre')).toContainText('Anything pending?');
  expect(posts).toEqual([]);
  expect(JSON.stringify(await page.evaluate(() => window.fsEvents))).not.toMatch(/reader@example|Test Reader|Ocean/);
});

test('no page sells a report that is not ready', async ({ page, request }) => {
  for (const path of [readerHome, '/newsletters/', '/newsletters/condo-watch/', '/site-brief/', '/research/', '/news/', '/about/']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('a[href*="buy.stripe.com"],a[href*="checkout.stripe.com"]'), path).toHaveCount(0);
    await expect(page.locator('main'), path).not.toContainText(/\$499|\$399|free trial|14 days free|two free weeks/i);
  }
  await page.goto('/newsletters/');
  await expect(page.locator('main')).toContainText('Neither is on sale yet');
  await expect(page.getByRole('link', { name: 'Join the interest list' })).toHaveCount(2);
  // People who already pay can still manage their plan.
  await expect(page.getByRole('link', { name: 'manage your subscription' })).toHaveAttribute('href', /^https:\/\/billing\.stripe\.com\/p\/login\//);
  if (process.env.SITE_BASE_URL) expect((await request.get('/publication-client/products.json')).status()).toBe(404);
});

test('old addresses lead to their replacement and keep the search', async ({ page }) => {
  for (const [from, to] of [['/fort-lauderdale/', '/search/'], ['/fort-lauderdale/meetings/', '/meetings/'], ['/fort-lauderdale/method/', '/about/#methodology'], ['/map/', '/fort-lauderdale/neighborhoods/'],
    ['/newsletter/', '/newsletters/'], ['/newsletters/development-watch/', '/newsletters/'], ['/fort-lauderdale/briefs/', '/news/'], ['/fort-lauderdale/broward-record/', '/research/#parcel'], ['/fort-lauderdale/storm/', '/fort-lauderdale/neighborhoods/']]) {
    await page.goto(from, { waitUntil: 'commit' });
    await expect.poll(() => { const u = new URL(page.url()); return u.pathname + u.hash; }, { message: from }).toBe(to);
    await expect(page.locator('h1').first()).toBeVisible();
  }
  await page.goto('/fort-lauderdale/?q=2001+N+Ocean+Blvd', { waitUntil: 'commit' });
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('2001 N Ocean Blvd');
});

test('private work stays off the public site', async ({ request }) => {
  test.skip(!process.env.SITE_BASE_URL, 'The local shell serves the whole repository. The finished build is what readers get.');
  for (const path of ['/cms/', '/cms/index.html', '/ops/', '/members/', '/server.py', '/_config.yml', '/README.md', '/publication-client/', '/publication-client/client.py', '/publication-client/story_status.json',
    '/supabase/config.toml', '/mailchimp/', '/tests/', '/data/florida_signal_cms.sqlite', '/archive/', '/package.json', '/AI_HANDOFF.md', '/fort-lauderdale/brand/', '/templates/city-coming-soon.html', '/newsletter/editions/2026-08-17-working-draft.md', '/.git/config', '/.env'])
    expect((await request.get(path)).status(), path).toBeGreaterThanOrEqual(400);
  const map = await (await request.get('/sitemap.xml')).text();
  expect(map).toContain('/site-brief/');
  expect(map).not.toMatch(/preview|brand|cms|my-signal|\/map\/|fort-lauderdale\/share/);
});

test('the meetings page and the homepage show each future meeting once', async ({ page }) => {
  await page.goto('/meetings/');
  const read = () => page.locator('[data-calendar-item]:visible').evaluateAll(rows => rows.map(r => ({ title: r.querySelector('h3').textContent, date: r.dataset.date, starts: r.dataset.startsAt, url: r.querySelector('h3 a').href })));
  const rows = await read(), today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  expect(new Set(rows.map(r => r.title + r.date)).size).toBe(rows.length);
  expect(rows.map(r => r.date)).toEqual(rows.map(r => r.date).sort());
  for (const r of rows) {
    expect(r.date >= today, r.title).toBe(true);
    if (r.starts) expect(Date.parse(r.starts)).toBeGreaterThan(Date.now());
    // Records the city marked TEST or Hidden on Dec. 26, 2026.
    expect(r.url).not.toMatch(/LEGID=(2287|2293|2294)\b/);
  }
  if (!rows.length) await expect(page.locator('[data-calendar-empty]')).toBeVisible();
  await page.goto(readerHome);
  const home = await read();
  expect(home.map(r => r.title + r.date)).toEqual(rows.slice(0, home.length).map(r => r.title + r.date));
});

const day = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() - offset * 86400000));
test('the front page opens with the news at every width', async ({ page }) => {
  test.skip(!process.env.SITE_BASE_URL, 'The build adds the page styles');
  for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [390, 844], [320, 700]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Florida Signal: development news and intelligence for Broward County');
    await expect(page.getByRole('heading', { name: 'Top stories' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    // The lead headline still starts on the first screen, under its picture and never on top of it.
    const title = await page.locator('.ed-lead h2').boundingBox(), picture = await page.locator('.ed-lead .street').boundingBox();
    expect(title.y).toBeLessThan(height);
    expect(title.y).toBeGreaterThanOrEqual(picture.y + picture.height);
  }
});

test('homepage features use dated records, link to the matching view and stay light', async ({ page }) => {
  test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build');
  const heavy = [];
  page.on('request', r => { if (/arcgis\.com|leaflet/.test(r.url())) heavy.push(r.url()); });
  await page.goto('/');
  await expect(page.locator('#explore h2')).toHaveText('See what’s coming. Know what it means for you.');
  const order = (await page.locator('main>section[id]').evaluateAll(all => all.map(s => s.id))).filter(id => !['decided', 'new-construction', 'for-me'].includes(id));
  expect(order).toEqual(['latest-intelligence', 'join', 'week', 'explore', 'your-view', 'site-brief', 'maps', 'next-market', 'partner', 'newsletters']);
  const data = await (await page.request.get('/assets/site-20261129/research-data.json')).json();
  await expect(page.locator('#week')).toHaveAttribute('data-through', data.through);
  await expect(page.locator('#week .dek')).toContainText(data.filings.slice(-7).reduce((a, b) => a + b).toLocaleString('en-US') + ' permit filings');
  await expect(page.locator('#week')).not.toContainText(/the week before|up \d+%|down \d+%/i); // No comparison until both weeks are cleared.
  for (const [promo, href] of [['neighborhoods', /^\/research\/#neighborhoods$/], ['map', /^\/research\/\?heat=on#data-room-live-map$/], ['nearby', /^\/nearby\/(#view-[a-z0-9-]+)?$/]]) {
    const card = page.locator(`.tool-cards [data-promo=${promo}]`);
    await expect(card).toHaveAttribute('href', href);
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.locator('img').evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
  }
  await expect(page.locator('[data-snapshot=neighborhoods]')).toContainText(/\d+, [A-Z][a-z]+\.? \d+.*20\d\d\.$/);
  expect(heavy).toEqual([]);
});

test('every page invites people in, high up and at the end', async ({ page }) => {
  test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build');
  const open = process.env.READER_MEMBERS_ACTIVE === 'true';
  for (const path of ['/', '/news/', '/research/', '/search/', '/site-brief/']) {
    await page.goto(path);
    await expect(page.locator('header .ed-sub')).toHaveAttribute('href', open ? '/my-signal/#join' : '/newsletters/#lede');
    await expect(page.locator('footer .ed-join')).toHaveCount(1);
    await expect(page.locator('footer').getByRole('link', { name: 'Advertise with us' })).toHaveAttribute('href', '/advertise/');
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  // Within two and a half phone screens, right after the lead stories.
  expect((await page.locator('#join h2').boundingBox()).y).toBeLessThan(844 * 2.5);
  if (!open) {
    await page.locator('#join input').fill('reader@example.com');
    await page.locator('#join button').click();
    await expect(page.locator('#signup-dialog')).toBeVisible();
    await expect(page.locator('#signup-email')).toHaveValue('reader@example.com');
  }
  await page.goto('/research/?address=801+Seabreeze+Blvd#parcel');
  await expect(page.locator('#ra-brief')).toHaveText('Request a $495 Site Brief');
});

test('the partner page promises labels and independence, and lists no rates', async ({ page }) => {
  await page.goto('/advertise/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Partner with Florida Signal');
  await expect(page.locator('main')).toContainText('Sponsors don’t choose, preview or change our stories');
  await expect(page.locator('main')).not.toContainText(/\$|subscribers|page views/);
});

test('every page names its parent company and links to it', async ({ page }) => {
  test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build');
  for (const path of ['/', '/news/', '/about/']) {
    await page.goto(path);
    const parent = page.locator('footer .ed-parent');
    await expect(parent).toHaveAttribute('href', 'https://grahamandgold.com/');
    await expect(parent).toContainText('Florida Signal is part of');
    await expect(parent.locator('img[alt="Graham & Gold"]')).toHaveCount(1);
    // Each address sits with its own name: the newsroom's here, the company's there.
    await expect(page.locator('.ed-legal p', { hasText: 'Newsroom' }).locator('a')).toHaveAttribute('href', 'mailto:desk@thefloridasignal.com');
    await expect(page.locator('.ed-legal p', { hasText: 'Company' }).locator('a')).toHaveAttribute('href', 'mailto:info@grahamandgold.com');
    await expect(page.locator('footer .ed-company a[href="https://grahamandgold.com/about.html"]')).toHaveText('Meet the founder');
    await expect(page.locator('footer a[href="/privacy/"]')).toHaveCount(1);
  }
});

test('Street View loads over the aerial only from Google, and never traps scrolling', async ({ page }) => {
  test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build');
  await page.route(/google\.com\/maps\/embed/, r => r.fulfill({ contentType: 'text/html', body: '<body style="background:#123">viewer</body>' }));
  await page.route(/maps\.googleapis\.com\/maps\/api\/streetview/, r => r.fulfill({ status: 403, body: '' }));
  await page.goto('/');
  const box = page.locator('.ed-lead .street');
  test.skip(!await box.getAttribute('data-street'), 'The lead story has no street view');
  await expect(box.locator('a img')).toBeVisible();
  if (!await box.getAttribute('data-street-photo')) await expect(box.locator('iframe')).toHaveCount(1, { timeout: 15000 });
  const look = box.getByRole('button');
  await expect(look).toHaveText('Look around');
  await look.click();
  await expect(box.locator('iframe')).toHaveCSS('pointer-events', 'auto');
  await expect(page.locator('.ed-lead .credit')).toHaveText(/^Google Street View, /); // The credit follows the picture on show.
  await expect(box.locator('iframe')).toHaveAttribute('src', /^https:\/\/www\.google\.com\/maps\/embed\?/);
  await look.click();
  await expect(box.locator('iframe')).toHaveCSS('pointer-events', 'none');
  expect(await box.getAttribute('data-photo')).toBe(null); // Google refused the still photo, so the aerial stays.
});
