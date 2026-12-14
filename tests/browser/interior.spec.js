const { test, expect } = require('./fixtures');

// The release renderer adds the edition to the verified artifact, after Jekyll.
test.skip(!process.env.SITE_BASE_URL, 'The local static shell precedes the signed reader build.');

const sections = [
  ['news/', 'news'], ['newsletters/', 'letters'], ['newsletters/condo-watch/', 'condo'],
  ['newsletters/development-watch/', 'development'], ['research/', 'research'],
  ['search/', 'search'], ['nearby/', 'nearby'], ['map/', 'map'], ['meetings/', 'calendar'],
  ['about/', 'about'], ['privacy/', 'privacy'], ['404.html', 'missing']
];
const tools = [
  ['', 'desk'], ['graphics/', 'research'], ['neighborhoods/', 'field'],
  ['method/', 'method'], ['storm/', 'storm'], ['meetings/', 'civic'],
  ['broward-record/', 'property'], ['brand/', 'brand']
].map(([route, key]) => ['fort-lauderdale/' + route, key]);

for (const [group, pages] of [['reader',sections],['city',tools]]) {
  test(group + ' pages share the edition, accessible menu and responsive layout', async ({ page, baseURL }) => {
    test.setTimeout(90000);
    // First paint and navigation must work independently of any data or tile server.
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
      ? route.continue() : route.abort());
    for (const [path, key] of pages) {
      await page.goto('/' + path, { waitUntil:'domcontentloaded' });
      await expect(page.locator('body')).toHaveAttribute('data-inside',key);
      await expect(page.locator('.ed-head .ed-brand')).toBeVisible();
      if (key === 'desk') {
        await expect(page.locator('#activity-chart')).toHaveRole('group');
        await expect(page.locator('#field-search-launcher label')).toHaveCSS('color','rgb(49, 80, 104)');
      }
      await expect(page.locator('#main h1').first()).toBeVisible();
      for (const width of [360, 768, 1440]) {
        await page.setViewportSize({ width, height: 870 });
        const layout = await page.evaluate(async () => {
          await document.fonts.ready;
          return {
            overflow: document.documentElement.scrollWidth > innerWidth,
            font: getComputedStyle(document.querySelector('#main h1')).fontFamily.split(',')[0],
            archivo: [...document.fonts].some(f => f.family.includes('Archivo') && !f.family.includes('fallback') && f.status==='loaded'),
            background: getComputedStyle(document.body).backgroundColor
          };
        });
        expect(layout, path + ' at ' + width).toEqual({
          overflow:false, font:'Archivo', archivo:true, background:'rgb(6, 23, 41)'
        });
      }
      const menu = page.locator('.ed-open');
      await menu.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#ed-menu .ed-close')).toBeFocused();
      await expect(page.locator('#ed-menu .ed-bill')).toContainText('Manage subscription');
      await page.keyboard.press('Escape');
      await expect(menu).toBeFocused();
    }
  });
}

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

test('professional views reuse all neighborhoods and share a reproducible comparison', async ({page}) => {
  await page.goto('/research/');
  await expect(page.locator('#ra-hood option')).toHaveCount(86);
  await expect(page.locator('.ra-polys path')).toHaveCount(86);
  await expect(page.locator('#ra-layer option')).toHaveCount(18);
  await page.getByRole('button',{name:'Developers',exact:true}).click();
  await expect(page.locator('#ra-layer')).toHaveValue('paired');
  await expect(page.locator('#ra-compare b')).toHaveText(['11','9','2']);
  await page.locator('#ra-compare [data-layer="demo"]').click();
  await expect(page.locator('#ra-layer')).toHaveValue('demo');
  await page.locator('#ra-lines').uncheck();
  await expect(page.locator('.ra-polys path').first()).toHaveCSS('stroke','none');
  await page.locator('#ra-hood').selectOption({label:'Coral Ridge'});
  await page.locator('#ra-share').click();
  const shared=await page.locator('#ra-copy').getAttribute('href');
  await page.setViewportSize({width:390,height:844});
  await page.goto(shared);
  await expect(page.locator('#ra-view')).toHaveValue('developers');
  await expect(page.locator('#ra-share')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#ra-hood')).toHaveValue('Coral Ridge');
  await expect(page.locator('#ra-layer')).toHaveValue('demo');
  await expect(page.locator('#ra-lines')).not.toBeChecked();
  await expect(page.locator('#ra-compare b')).toHaveText(['7','5','2']);
  await page.locator('#ra-lines').check();
  await expect(page.locator('.ra-polys .ra-selected')).not.toHaveCSS('stroke','none');
  for (const [view,layer,nums] of [
    ['agents','s',['1.86%','2.56%']], ['brokers','overlap',['77','7','2']],
    ['contractors','alter',['37','23','1']], ['design','dock',['9','8']],
    ['land-use','plans',['7','4','4']]
  ]) {
    await page.selectOption('#ra-view',view);
    await expect(page.locator('#ra-layer')).toHaveValue(layer);
    await expect(page.locator('#ra-compare b')).toHaveText(nums);
    expect(await page.locator('#ra-map').evaluate(m=>m.getBoundingClientRect().right<=innerWidth)).toBe(true);
  }
});

test('property and heat maps can hide city lines without hiding lot outlines', async ({page})=>{
  await page.goto('/research/#parcel');
  const lot=page.locator('#ra-aerial');
  await lot.scrollIntoViewIfNeeded();
  await expect(page.locator('#ra-place')).toContainText('1769 & 1841');
  await expect(lot.locator('path.ra-outline')).toHaveCount(86);
  const names=lot.locator('.fs-area-labels span');
  await expect(names).toHaveText(['Chula Vista Isles']);
  await expect(page.locator('#ra-status')).toContainText('Chula Vista Isles');
  expect(await names.first().evaluate(tag => {
    const name=tag.getBoundingClientRect();
    const controls=document.querySelector('#ra-bases').getBoundingClientRect();
    return name.top>=controls.bottom || name.left>=controls.right;
  })).toBe(true);
  await page.locator('#ra-parcel-lines').uncheck();
  await expect(names).toHaveCount(0);
  await expect(lot.locator('path.ra-outline')).toHaveCount(0);
  await expect(lot.locator('.leaflet-overlay-pane path')).toHaveCount(3);
  await page.locator('#ra-parcel-lines').check();
  await expect(names).toHaveText(['Chula Vista Isles']);
  await page.locator('#ra-fit').click();
  await expect(lot.locator('path.ra-outline')).toHaveCount(86);
  await expect(page.locator('#ra-street')).toHaveAttribute('href',/map_action=pano/);
  // The field map uses Leaflet's canvas renderer. Check the actual strokes before and
  // after switching the overlay, independent of the presence of points or raster tiles.
  const linePixels=()=>page.locator('#data-room-map .leaflet-overlay-pane canvas').first().evaluate(canvas=>{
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
});

test('old graphic links lead to the appropriate section within Research',async ({page})=>{
  await page.goto('/fort-lauderdale/graphics/#place-lens');
  await expect(page).toHaveURL(/\/research\/#neighborhoods$/);
  await expect(page.locator('#ra-question')).toBeVisible();
});
