const { test, expect } = require('./fixtures');

// The release renderer adds the edition to the verified artifact, after Jekyll.
test.skip(!process.env.SITE_BASE_URL, 'The local static shell precedes the signed reader build.');

const pages = [
  ['news/', 'news'], ['development/', 'development'], ['site-brief/', 'brief'], ['newsletters/', 'letters'], ['newsletters/condo-watch/', 'condo'],
  ['research/', 'research'], ['search/', 'search'], ['nearby/', 'nearby'], ['meetings/', 'calendar'], ['about/', 'about'], ['privacy/', 'privacy'],
  ['404.html', 'missing'], ['fort-lauderdale/neighborhoods/', 'field'], ['fort-lauderdale/graphics/?embed=1', 'research']
];

test('every page shares the header, menu, type and layout at each width', async ({ page, baseURL }) => {
  test.setTimeout(180000);
  // First paint and navigation must work without any data or tile server.
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin ? route.continue() : route.abort());
  for (const [path] of pages) {
    await page.goto('/' + path, { waitUntil: 'domcontentloaded' });
    if (path.includes('embed')) continue;
    await expect(page.locator('.ed-head .ed-brand')).toBeVisible();
    await expect(page.locator('#main h1')).toHaveCount(1);
    for (const width of [360, 375, 390, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 870 });
      const layout = await page.evaluate(async () => {
        await document.fonts.ready;
        const main = document.querySelector('#main'), css = getComputedStyle(main.querySelector('h1')), own = getComputedStyle(main).backgroundColor;
        return { overflow: document.documentElement.scrollWidth > innerWidth, font: css.fontFamily.split(',')[0], strong: Number(css.fontWeight) >= 550,
          background: own === 'rgba(0, 0, 0, 0)' ? getComputedStyle(document.body).backgroundColor : own };
      });
      // One look: the same near-black navy and the same headline face on every page.
      expect(layout, path + ' at ' + width).toEqual({ overflow: false, font: 'Archivo', strong: true, background: 'rgb(4, 17, 30)' });
    }
    await page.setViewportSize({ width: 390, height: 870 });
    const menu = page.locator('.ed-open');
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#ed-menu .ed-close')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
  }
});

test('the news feed opens a readable story with a working jump to primary sources', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/news/');
  const first = page.locator('main .story-list article h3 a').first();
  if (!await first.count()) {
    await expect(page.locator('main .story-list')).toContainText('editorial review');
    return;
  }
  await first.click();
  await expect(page.locator('body')).toHaveAttribute('data-inside','story');
  await page.locator('.in-source-link').click();
  await expect(page.locator('article .source-trail h2')).toBeInViewport();
  await expect(page.locator('article .source-trail li a').first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

const R = require('../../assets/site-20261129/research-data.js');
test('professional views reuse all neighborhoods, match the daily file and share a reproducible comparison', async ({page}) => {
  await page.goto('/research/#neighborhoods');
  const file = R.check(await page.evaluate(() => fetch('/assets/site-20261129/research-data.json').then(r => r.json())));
  const span = R.window(file, 90), of = layer => R.tally(file, layer, span.start, span.end);
  const index = name => file.areas.findIndex(a => a.startsWith(name + ' A') || a === name);
  await page.locator('#ra-hood').click();
  await expect(page.locator('#ra-hoods [role=option]')).toHaveCount(86);
  await page.keyboard.press('Escape');
  await expect(page.locator('.ra-polys path')).toHaveCount(86);
  await expect(page.locator('#ra-layer optgroup')).toHaveCount(4);
  await expect(page.locator('#ra-layer option')).toHaveCount(18);
  await expect(page.locator('#ra-dates')).toHaveText(R.dates(span.start, span.end));
  const top = Math.max(...of('build').areas);
  await expect(page.locator('#ra-ranking b').first()).toHaveText(String(top));
  await expect(page.locator('#ra-finding')).toContainText(top + ' address');
  await expect(page.locator('#ra-change')).toContainText('Citywide applications: ' + of('build').applications);

  await page.getByRole('button',{name:'Developers',exact:true}).click();
  await page.locator('#ra-hood').fill('coral ridge');
  await page.locator('#ra-hoods [role=option]').filter({ hasText: /^Coral Ridge\d+$/ }).click();
  await expect(page.locator('#ra-question')).toHaveText('New construction in Coral Ridge');
  const ridge = index('Coral Ridge');
  const pair = R.both(file, 'build', 'demo', span.start, span.end).areas[ridge];
  await expect(page.locator('#ra-compare b').nth(0)).toHaveText(String(of('build').areas[ridge]));
  await expect(page.locator('#ra-compare b').nth(1)).toHaveText(String(of('demo').areas[ridge]));
  await expect(page.locator('#ra-compare b').nth(2)).toHaveText(String(pair));
  await page.locator('#ra-compare [data-layer="demo"]').click();
  await expect(page.locator('#ra-layer')).toHaveValue('demo');
  await page.locator('#ra-period').selectOption('30');
  await page.locator('#ra-lines').uncheck();
  await expect(page.locator('.ra-polys path').first()).toHaveCSS('stroke','none');
  await page.locator('#ra-share').click();
  const shared=await page.locator('#ra-copy').getAttribute('href');
  expect(new URL(page.url()).search).toBe(new URL(shared).search); // A refresh or the Back button keeps this view.
  await page.setViewportSize({width:390,height:844});
  await page.goto('/about/');
  await page.goto(shared);
  await expect(page.locator('#ra-view')).toHaveValue('developers');
  await expect(page.locator('#ra-share')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#ra-hood')).toHaveValue('Coral Ridge');
  await expect(page.locator('#ra-layer')).toHaveValue('demo');
  await expect(page.locator('#ra-period')).toHaveValue('30');
  await expect(page.locator('#ra-lines')).not.toBeChecked();
  await page.locator('#ra-lines').check();
  await expect(page.locator('.ra-polys .ra-selected')).not.toHaveCSS('stroke','none');
  const reasons = new Set();
  for (const [view,layer] of [['agents','home'],['brokers','vc'],['contractors','alter'],['design','dock'],['land-use','plans'],['developers','build']]) {
    await page.selectOption('#ra-view',view);
    await expect(page.locator('#ra-layer')).toHaveValue(layer);
    expect(await page.locator('#ra-compare button').count()).toBeGreaterThan(2);
    reasons.add(await page.locator('#ra-why').textContent());
    expect(await page.locator('#ra-also a').count()).toBe(3);
    expect(await page.locator('#ra-map').evaluate(m=>m.getBoundingClientRect().right<=innerWidth)).toBe(true);
  }
  expect(reasons.size).toBe(6); // Six different explanations, not one headline reworded.
  await page.getByRole('button',{name:'Reset map'}).click();
  await expect(page.locator('#ra-view')).toHaveValue('all');
  await expect(page.locator('#ra-period')).toHaveValue('90');
});

test('research shows one tool at a time, and links, Back and saved dates all hold', async ({page}) => {
  await page.goto('/research/');
  await expect(page.locator('#overview')).toBeVisible();
  await expect(page.locator('#parcel')).toBeHidden();
  await page.locator('.ra-nav').getByRole('link',{name:'Filing trends'}).click();
  await expect(page.locator('#trends')).toBeVisible();
  await expect(page.locator('#neighborhoods')).toBeHidden();
  await expect(page.locator('#ra-trend-rows tr')).toHaveCount(10);
  await page.locator('.ra-nav').getByRole('link',{name:'Property lookup'}).click();
  await expect(page.locator('#parcel')).toBeVisible();
  await expect(page.locator('#trends')).toBeHidden();
  await page.goBack();
  await expect(page.locator('#trends')).toBeVisible();
  for (const [hash, shown] of [['#value-universe','#value-universe'],['#data-room-live-map','#data-room-live-map'],['#ra-sequence','#ra-sequence'],['#neighborhoods','#ra-map']]) {
    await page.goto('/about/');
    await page.goto('/research/' + hash);
    await expect(page.locator(shown)).toBeVisible();
  }
  await page.goto('/about/');
  await page.goto('/research/?layer=dock&dates=2026-07-01_2026-07-31#neighborhoods');
  await expect(page.locator('#ra-dates')).toHaveText('July 1 – July 31, 2026');
  await expect(page.locator('#ra-period')).toHaveValue('custom');
  await page.locator('#ra-to').fill('2026-06-01');
  await page.locator('#ra-to').dispatchEvent('change');
  await expect(page.locator('#ra-to')).toHaveAttribute('aria-invalid','true');
  await expect(page.locator('#ra-dates')).toHaveText('July 1 – July 31, 2026');
  await page.goto('/about/');
  await page.goto('/research/#my-report');
  await expect(page.getByRole('heading',{name:'My Report'})).toBeVisible();
  await expect(page.locator('.field-brief-drawer')).toContainText('lives only in this browser');
});

test('each tool’s address opens at the top of that tool, not partway down', async ({page}) => {
  for (const hash of ['#neighborhoods','#today','#parcel','#data-room-live-map']) {
    await page.goto('/about/');
    await page.goto('/research/' + hash);
    await expect(page.locator('#data-room-map-window')).not.toBeEmpty();
    await page.waitForTimeout(500);
    await expect(page.locator('.ra-nav')).toBeInViewport();
  }
});

test('trends hold back a change when records are missing or start too late', async ({page}) => {
  const file = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'../../assets/site-20261129/research-data.json'),'utf8'));
  const end = R.window(file, 7);
  file.gaps = { ...file.gaps, roof: [[end.start, end.start]] };
  await page.route('**/research-data.json*', r => r.fulfill({ json: file }));
  await page.goto('/research/?days=30#today');
  const row = name => page.locator('#ra-trend-rows tr', { hasText: name });
  await expect(row('Re-roofing')).toContainText('Records missing');
  await expect(row('Re-roofing')).not.toContainText('%');
  await expect(page.locator('#ra-trend-gaps')).toContainText(/“Records missing” covers [A-Z]/);
  await page.locator('#ra-trend-period').selectOption('180');
  await expect(row('Demolition')).toContainText('No comparison');
  await expect(page.locator('#ra-trend-note')).toContainText('too early for a fair comparison');
});

test('research keeps an older, dated view when today’s file fails, and never reads as zero', async ({page}) => {
  await page.route('**/research-data.json*', r => r.fulfill({ status: 503, body: '' }));
  await page.goto('/research/#neighborhoods');
  await expect(page.locator('#ra-dates')).toHaveText('Sept. 14 – Dec. 12, 2026');
  await expect(page.locator('#ra-ranking b').first()).toHaveText('11');
  await page.locator('.ra-nav').getByRole('link',{name:'Filing trends'}).click();
  await expect(page.locator('#ra-trend-rows')).toContainText('isn’t a report of zero activity');
});

test('the lot stays clear up close, and the heat map can hide city lines', async ({page})=>{
  await page.goto('/research/#parcel');
  const lot=page.locator('#ra-aerial');
  await lot.scrollIntoViewIfNeeded();
  await expect(page.locator('#ra-place')).toHaveText('1769 SW 29th Avenue');
  await expect(lot.locator('.ra-lot')).toHaveText(['1769','1841']);
  // Up close there is only the lot. Neighborhood lines and names come with the wider view, clear of the controls.
  const names=lot.locator('.fs-area-labels span');
  await expect(lot.locator('path.ra-outline')).toHaveCount(0);
  await expect(lot.locator('.leaflet-overlay-pane path')).toHaveCount(3);
  await page.locator('#ra-fit').click();
  await expect(lot.locator('path.ra-outline')).toHaveCount(86);
  await expect(names.first()).toBeVisible();
  await page.locator('#ra-fit').click();
  await expect(lot.locator('path.ra-outline')).toHaveCount(0);
  await page.locator('.ra-nav').getByRole('link',{name:'Activity map'}).click();
  // The field map uses Leaflet's canvas renderer. Check the actual strokes before and
  // after switching the overlay, independent of the presence of points or raster tiles.
  const linePixels=()=>page.locator('#data-room-map .leaflet-overlay-pane canvas').first().evaluate(canvas=>{
    if(!canvas.width)return 0; // Still measuring itself after the tool opened.
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    let count=0;
    for(let i=0;i<pixels.length;i+=4) {
      if (Math.abs(pixels[i]-143)<4 && pixels[i+1]>243 && Math.abs(pixels[i+2]-239)<4 && pixels[i+3]>100) count++;
    }
    return count;
  });
  await expect.poll(linePixels,{timeout:15000}).toBeGreaterThan(150);
  const labels=page.locator('#data-room-map .fs-area-labels span');
  await expect(labels.first()).toBeVisible();
  await page.locator('[data-lines]').uncheck();
  await expect(labels).toHaveCount(0);
  await expect.poll(linePixels).toBeLessThan(100);
  await page.locator('[data-lines]').check();
  await expect(labels.first()).toBeVisible();
  await expect.poll(linePixels).toBeGreaterThan(150);
  const heat=page.locator('.data-room-map-panel [data-map-overlay=heat]'),pins=page.locator('[data-pins]');
  await expect(heat).toHaveText('Show heat map');
  await expect(page.locator('[data-heat-legend]')).toBeHidden();
  await heat.click();
  await expect(heat).toHaveText('Hide heat map',{timeout:25000});
  await expect(heat).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('[data-heat-legend]')).toBeVisible();
  await expect(pins).not.toBeChecked();
  await pins.check();
  await heat.click();
  await expect(heat).toHaveText('Show heat map');
  await expect(pins).toBeChecked();
});

test('old graphic links lead to the appropriate section within Research',async ({page})=>{
  await page.goto('/fort-lauderdale/graphics/#place-lens');
  await expect(page).toHaveURL(/\/research\/#neighborhoods$/);
  await expect(page.locator('#ra-question')).toBeVisible();
});

test('a new leader in the daily file changes the ranking, the finding and the map without any page edit', async ({page}) => {
  const file = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'../../assets/site-20261129/research-data.json'),'utf8'));
  const target = file.areas.findIndex(a => a.startsWith('Rio Vista')), last = file.filings.length - 1;
  for (let i = 0; i < 60; i++) file.applications.push([last - i % 30, 0, 900000 + i, target]);
  await page.route('**/research-data.json*', r => r.fulfill({ json: file }));
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/about/');
    await page.goto('/research/#neighborhoods');
    await expect(page.locator('#ra-finding')).toContainText('Rio Vista has the most');
    await expect(page.locator('#ra-ranking b').first()).toHaveText(/^[6-9]\d$/);
    await expect(page.locator('.ra-polys .ra-selected title')).toContainText('Rio Vista');
  }
});

test('the nearby list and filing timelines carry the daily file’s dates', async ({page}) => {
  await page.goto('/research/?parcel=504217100130#parcel');
  await expect(page.locator('#ra-nearby')).toContainText('found');
  await page.goto('/about/');
  await page.goto('/research/#ra-sequence');
  await expect(page.locator('#ra-sequence .ra-track').first()).toContainText(/filed first, \d+ days? apart/);
  await expect(page.locator('#places')).not.toContainText('undefined');
});

test('My Report is readable, closes with Escape and returns to where the reader was', async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => localStorage.setItem('florida-signal-field-brief-v1', JSON.stringify([{ id: 'permit:TEST', title: 'Test record', meta: 'For this test', url: 'https://thefloridasignal.com/' }])));
    await page.goto('/research/#overview');
    const open = page.locator('[data-field-brief-open]:visible').first();
    await open.click();
    const panel = page.getByRole('dialog', { name: 'My Report' });
    await expect(panel.locator('header').getByRole('button', { name: 'Close My Report' })).toBeFocused();
    // Dark enough to read on the light panel, close button and saved titles included.
    const light = await panel.evaluate(el => [...el.querySelectorAll('header h2, header span, header button, .field-brief-list h3, .field-brief-list p')]
      .map(node => Math.max(...getComputedStyle(node).color.match(/\d+/g).slice(0, 3).map(Number))).filter(value => value > 130));
    expect(light).toEqual([]);
    const buttons = await panel.locator('footer button').evaluateAll(list => new Set(list.map(b => Math.round(b.getBoundingClientRect().width))).size);
    expect(buttons).toBe(1);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(open).toBeFocused();
  }
});

test('no picture is stretched on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/news/');
  const stories = await page.locator('main a[href^="/news/fsa_"]').evaluateAll(links => [...new Set(links.map(a => a.getAttribute('href')))].slice(0, 4));
  for (const path of ['/', '/development/', '/about/', '/site-brief/', ...stories]) {
    await page.goto(path);
    const bent = await page.evaluate(() => [...document.images].filter(i => i.offsetWidth > 40 && i.naturalWidth > 1 && !/\.svg/.test(i.src) && getComputedStyle(i).objectFit === 'fill'
      && Math.abs(i.offsetWidth / i.offsetHeight / (i.naturalWidth / i.naturalHeight) - 1) > .04).map(i => i.currentSrc));
    expect(bent, path).toEqual([]);
  }
});

test('an address gets facts about the place, and says nothing it can’t support', async ({ page }) => {
  const headers = { 'access-control-allow-origin': '*' }, day = s => Date.parse(s + 'T00:00:00Z'), asked = [];
  const ring = [[-80.2899, 26.1469], [-80.2882, 26.1467], [-80.2882, 26.1462], [-80.2896, 26.1461], [-80.2899, 26.1469]];
  let stateUp = true;
  await page.route('https://services.arcgis.com/**/query?*', r => {
    const q = new URL(r.request().url()).searchParams; asked.push(q.get('outFields'));
    const lot = { FOLIO: '494131060250', SITUS_STREET_NUMBER: '10500', SITUS_STREET_DIRECTION: 'NW', SITUS_STREET_NAME: '18', SITUS_STREET_TYPE: 'CT', SITUS_CITY: 'PL', SITUS_ZIP_CODE: 333223553, BEDS: 4, BATHS: 2,
      SALE_DATE_1: day('2024-02-28'), STAMP_AMOUNT_1: 5740, SALE1_QUAL_CODE: '01', SALE_DATE_2: day('2015-11-29'), STAMP_AMOUNT_2: .7, SALE2_QUAL_CODE: '11', SALE_DATE_3: day('2018-08-10'), STAMP_AMOUNT_3: 3115, SALE3_QUAL_CODE: '01' };
    return r.fulfill({ headers, json: q.get('f') === 'json' ? { features: [{ attributes: lot }] } : { type: 'FeatureCollection', features: [{ type: 'Feature', properties: lot, geometry: q.get('returnGeometry') === 'false' ? null : { type: 'Polygon', coordinates: [ring] } }] } });
  });
  await page.route('https://services9.arcgis.com/**', r => { asked.push(new URL(r.request().url()).searchParams.get('outFields'));
    return stateUp ? r.fulfill({ headers, json: { features: [{ attributes: { DOR_UC: '001', JV: 681920, ASMNT_YR: 2026, ACT_YR_BLT: 1989, TOT_LVG_AR: 2580, LND_SQFOOT: 20284, NO_RES_UNT: 1, SALE_PRC1: 100, SALE_YR1: 2025, SALE_MO1: '03', QUAL_CD1: '11' } }] } }) : r.abort(); });
  for (const width of [390, 1280]) {
    stateUp = true;
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/research/#parcel');
    await page.locator('#ra-search input').fill('10500 nw 18th court');
    await page.locator('#ra-search button').click();
    // One match opens by itself.
    await expect(page.locator('#ra-place')).toHaveText('10500 NW 18th Court');
    await expect(page.locator('#ra-where')).toHaveText('Plantation, FL 33322');
    await expect(page.locator('#ra-status')).toHaveText('Four-bedroom, two-bath house, built in 1989.');
    await expect(page.locator('#ra-facts')).toContainText('$681,920');
    // A $100 family transfer is not a sale.
    await expect(page.locator('#ra-sales li')).toHaveText(['Feb. 2024$820,000', 'Aug. 2018$445,000']);
    await expect(page.locator('#ra-around')).toBeHidden();
    // The address opens in Google Maps. The middle of the lot can put Street View on the road behind it.
    await expect(page.locator('#ra-street')).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=10500%20NW%2018th%20Court%2C%20Plantation%2C%20FL%2033322');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    stateUp = false;
    await page.locator('#ra-search button').click();
    await expect(page.locator('#ra-status')).toHaveText('Some details aren’t available right now.');
    await expect(page.locator('#ra-facts')).toContainText('Last sale before Oct. 2024');
    await expect(page.locator('#ra-facts')).not.toContainText(/county value|\$0|NaN|undefined/);
  }
  expect(asked.join()).not.toMatch(/OWN|NAME_LINE|EXEMPT|HMSTD|HOMESTEAD/);
});
