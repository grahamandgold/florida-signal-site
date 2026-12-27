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
test('the weekly permit map draws once, fits its frame and says so when records fail', async ({ page }) => {
  await page.goto(readerHome);
  const through = await page.locator('[data-week-map]').getAttribute('data-through') || day(0);
  const rows = [['A', '101 First Ave', 26.115], ['B', '222 Second Ave', 26.16], ['C', '222 Second Ave', 26.16]].map(([permit_number, address, lat], i) => ({ permit_number, address, lat, lon: -80.14, applied_date: through, permit_type: 'Roof' }));
  const range = { ...cors, 'content-range': '0-2/3', 'access-control-expose-headers': 'content-range' };
  let fail = false;
  await permits(page, r => r.request().url().includes('lat.is.null') ? r.fulfill({ headers: cors, json: [{ permit_type: 'Contractor Document Updates' }, { permit_type: 'Contractor Document Updates' }] }) : fail ? r.fulfill({ status: 500, headers: cors, json: {} }) : r.fulfill({ headers: range, json: rows }));
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(readerHome);
    const week = page.locator('[data-week-map]'), fold = page.getByRole('button', { name: 'Show this week’s map' });
    // A phone folds the map, and loads it only when the reader opens it.
    if (process.env.SITE_BASE_URL && width < 640) { await expect(week).toBeHidden(); await expect(week).not.toHaveAttribute('data-state', 'ready'); await fold.click(); }
    await week.scrollIntoViewIfNeeded();
    await expect(week).toHaveAttribute('data-state', 'ready', { timeout: 20000 });
    await expect(week.locator('.leaflet-container')).toHaveCount(1);
    await expect(week.locator('figcaption')).toContainText('3 permit filings on the map');
    // The homepage uses the same navy county map as Research, not raw street tiles.
    await expect(week.locator('img[src*="broward.svg"]')).toBeVisible();
    await expect(week.locator('.leaflet-tile')).toHaveCount(0);
    for (const label of await week.locator('.map-names .area').allTextContents()) expect(label).toMatch(/\S \d+$/);
    const box = await week.locator('.leaflet-container').boundingBox();
    if (process.env.SITE_BASE_URL) expect(box.height).toBeGreaterThanOrEqual(300); // The build adds the page styles.
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  fail = true;
  await page.reload();
  await page.locator('[data-week-map]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-week-map]')).toHaveAttribute('data-state', 'unavailable', { timeout: 20000 });
  await expect(page.locator('[data-week-map]')).toContainText('The map isn’t empty, it’s unavailable.');
  fail = false;
  await page.locator('[data-week-map]').getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-week-map]')).toHaveAttribute('data-state', 'ready', { timeout: 20000 });
});

test('the map caption and the preview cards give the same week, even when its last day was quiet', async ({ page }) => {
  await page.goto(readerHome);
  const through = await page.locator('[data-week-map]').getAttribute('data-through');
  test.skip(!through, 'The build adds the finished week');
  const quiet = new Date(Date.parse(through + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  await permits(page, r => r.request().url().includes('lat.is.null') ? r.fulfill({ headers: cors, json: [] }) : r.fulfill({ headers: { ...cors, 'content-range': '0-0/1', 'access-control-expose-headers': 'content-range' }, json: [{ permit_number: 'A', address: '101 First Ave', lat: 26.115, lon: -80.14, applied_date: quiet, permit_type: 'Roof' }] }));
  await page.reload();
  const week = page.locator('[data-week-map]');
  await week.scrollIntoViewIfNeeded();
  await expect(week).toHaveAttribute('data-state', 'ready', { timeout: 20000 });
  const dates = async l => (await l.textContent()).match(/\w+\.? \d+(?:, \d{4})? – \w+\.? \d+, \d{4}/)[0];
  expect(await dates(week.locator('figcaption'))).toBe(await dates(page.locator('[data-snapshot=heat]')));
});

test('the identity strip says what Florida Signal is without burying the lead story', async ({ page }) => {
  test.skip(!process.env.SITE_BASE_URL, 'The build adds the page styles');
  for (const [width, height, most] of [[1440, 900, 90], [768, 1024, 140], [390, 844, 155], [320, 700, 160]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const strip = page.locator('.identity');
    await expect(strip.getByRole('heading', { level: 1 })).toHaveText('Florida Development News & Intelligence');
    await expect(strip).toContainText('Original reporting on real estate, construction and the decisions shaping Florida’s future.');
    await expect(strip.getByRole('link', { name: 'Current coverage focus Broward County' })).toHaveAttribute('href', '/about/#coverage');
    expect((await strip.boundingBox()).height).toBeLessThanOrEqual(most);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    // The lead headline still starts on the first screen.
    expect((await page.locator('.ed-lead h2').boundingBox()).y).toBeLessThan(height);
  }
});

test('homepage research features use dated records, link to the matching view and stay light', async ({ page }) => {
  test.skip(!process.env.SITE_BASE_URL, 'Needs the finished build');
  const heavy = [];
  page.on('request', r => { if (/arcgis\.com|leaflet\.heat/.test(r.url())) heavy.push(r.url()); });
  await page.goto('/');
  await expect(page.locator('#explore h2')).toHaveText('See what’s coming. Know what it means for you.');
  await expect(page.locator('#explore .intro-name')).toHaveText('Florida Signal Intelligence');
  const order = await page.locator('main>section').evaluateAll(all => all.map(s => s.id));
  expect(order.filter(Boolean)).toEqual(['latest-intelligence', 'explore', 'more', 'spotlight', 'newsletters', 'next-market', 'market', 'site-brief']);
  for (const [promo, href] of [['neighborhoods', '/research/#neighborhoods'], ['map', '/research/?heat=on#data-room-live-map'], ['property', '/research/#parcel'], ['nearby', '/nearby/#view-north-ocean']]) {
    const card = page.locator(`.tool-cards [data-promo=${promo}]`);
    await expect(card).toHaveAttribute('href', href);
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.locator('img').evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
  }
  await expect(page.locator('[data-snapshot=neighborhoods]')).toContainText(/\d+, [A-Z][a-z]+\.? \d+.*20\d\d\.$/);
  await expect(page.locator('#spotlight [data-promo=spotlight]')).toHaveAttribute('href', '/research/?parcel=504217100130#parcel');
  const bars = page.locator('#market .bars li');
  expect(await bars.count()).toBeGreaterThanOrEqual(3);
  await expect(page.locator('#market')).toContainText('applications');
  expect(heavy).toEqual([]);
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
  await expect(box.locator('iframe')).toHaveAttribute('src', /^https:\/\/www\.google\.com\/maps\/embed\?/);
  await look.click();
  await expect(box.locator('iframe')).toHaveCSS('pointer-events', 'none');
  expect(await box.getAttribute('data-photo')).toBe(null); // Google refused the still photo, so the aerial stays.
});
