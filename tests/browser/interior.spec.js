const { test, expect } = require('./fixtures');

// The release renderer adds the edition to the verified artifact, after Jekyll.
test.skip(!process.env.SITE_BASE_URL, 'The local static shell precedes the signed reader build.');

const sections = [
  ['news/', 'news'], ['newsletters/', 'letters'], ['newsletters/condo-watch/', 'condo'],
  ['newsletters/development-watch/', 'development'], ['research/', 'research'],
  ['search/', 'search'], ['map/', 'map'], ['meetings/', 'calendar'],
  ['about/', 'about'], ['privacy/', 'privacy'], ['404.html', 'missing']
];
const tools = [
  ['', 'desk'], ['graphics/', 'room'], ['neighborhoods/', 'field'],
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
