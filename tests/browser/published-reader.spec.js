const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { test, expect, readerHome } = require('./fixtures');

test.skip(!process.env.SITE_BASE_URL, 'Requires a published reader or its built Pages artifact.');

async function approvedArticles(request) {
  const response = await request.get('/publication-state.json');
  expect(response.status()).toBe(200);
  const result = execFileSync(process.env.READER_TEST_PYTHON || 'python3', [
    path.join(__dirname, '../read_signed_articles.py')
  ], { input: await response.body(), encoding: 'utf8', maxBuffer: 12 * 1024 * 1024 });
  return JSON.parse(result);
}

const { date: apDate } = require('../../assets/site-20261129/current-now.js');

async function checkCard(card, article) {
  const link = card.locator('h3 a');
  await expect(link).toHaveText(article.display_headline || article.headline);
  await expect(link).toHaveAttribute('href', article.canonical_path);
  const date = card.locator('time');
  await expect(date).toHaveAttribute('datetime', article.published_at);
  await expect(date).toHaveText(apDate(article.published_at));
}

async function rejectUnsolicitedNews(page) {
  await page.route('**/api/cms', route => route.fulfill({ json: {
    configured: true, connected: true, stories: [
      { id: 'test-public', title: 'Unsolicited approved test story', review_status: 'approved', source_links: ['https://example.com/record'] },
      { id: 'test-private', title: 'Unsolicited private test draft', review_status: 'draft', source_links: ['https://example.com/record'] }
    ]
  } }));
}

test('published news and article details match the approved publication', async ({ page, request }) => {
  const articles = await approvedArticles(request);
  await rejectUnsolicitedNews(page);
  await page.goto('/news/');
  const list = page.locator('main .story-list');
  await expect(list).toBeVisible();
  // One picture a story, and a wide view that doesn't show the site itself says so.
  await expect(page.locator('main .story-list article>.shot img')).toHaveCount(articles.length);
  await expect(page.locator('main .in-credit')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Aerials · Broward County Property Appraiser');
  const cards = list.locator('article');
  await expect(cards).toHaveCount(articles.length);
  await expect(page.locator('body')).not.toContainText(/Unsolicited (?:approved test story|private test draft)/);
  if (!articles.length) {
    await expect(list).toContainText('Our first articles are in editorial review.');
    return;
  }
  for (const [index, article] of articles.entries()) await checkCard(cards.nth(index), article);

  // Exercise the photo/credit path whenever a current approved article supplies one.
  const article = articles.find(row => row.media.some(media => media.role === 'photo')) || articles[0];
  await list.getByRole('link', { name: article.display_headline || article.headline, exact: true })
    .and(list.locator(`a[href="${article.canonical_path}"]`)).click();
  const doc = page.locator('main article[data-article-id]');
  await expect(doc).toHaveAttribute('data-article-id', article.article_id);
  await expect(doc).toHaveAttribute('data-revision-id', article.revision_id);
  await expect(doc).toHaveAttribute('data-content-hash', article.content_hash);
  await expect(doc).toHaveAttribute('data-public-context-hash', article.public_context_hash);
  await expect(doc.getByRole('heading', { level: 1 })).toHaveText(article.headline);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://thefloridasignal.com' + article.canonical_path);
  await expect(doc.getByRole('heading', { name: 'Sources', exact: true })).toBeVisible();
  const sourceLinks = doc.locator('.source-trail li a');
  expect(article.source_refs.length).toBeGreaterThan(0);
  await expect(sourceLinks).toHaveCount(article.source_refs.length);
  for (const [index, ref] of article.source_refs.entries()) {
    await expect(sourceLinks.nth(index)).toBeVisible();
    await expect(sourceLinks.nth(index)).toHaveAttribute('href', ref.url);
  }
  const photos = article.media.filter(media => media.role === 'photo');
  await expect(doc.locator('.article-photo')).toHaveCount(photos.length);
  for (const [index, photo] of photos.entries()) {
    const figure = doc.locator('.article-photo').nth(index);
    await expect(figure.locator('img')).toHaveAttribute('src', new URL(photo.source_url).pathname);
    await expect(figure.locator('img')).toHaveAttribute('alt', photo.alt);
    if (photo.caption) await expect(figure.locator('figcaption')).toHaveText(photo.caption);
  }
  await expect(doc.getByRole('button', { name: 'Get the free newsletter', exact: true })).toBeVisible();
});

test('homepage leads with approved stories and their dates', async ({ page, request }) => {
  const articles = await approvedArticles(request);
  await rejectUnsolicitedNews(page);
  await page.goto(readerHome);
  const news = page.getByRole('region', { name: 'Top stories', exact: true });
  await expect(news).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Unsolicited (?:approved test story|private test draft)/);
  await expect(page.locator('.header-account,[data-source-feeds],#source-health,a[href^="/__editorial_review__"]')).toHaveCount(0);
  if (process.env.READER_MEMBERS_ACTIVE !== 'true') await expect(page.locator('a[href^="/my-signal"]')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Website analytics', exact: true })).toBeHidden();
  if (!articles.length) return;
  const approved = new Map(articles.map(a => [a.canonical_path, a]));
  const cards = page.locator('.ed-lead,.ed-row');
  const shown = await cards.evaluateAll(nodes => nodes.map(el => ({
    url: el.querySelector('a').getAttribute('href'), revision: el.dataset.revisionId, title: el.querySelector('h2,h3').textContent.trim(),
    date: el.querySelector('time').getAttribute('datetime'), day: el.querySelector('time').textContent })));
  expect(shown.length).toBeGreaterThanOrEqual(1);
  expect(new Set(shown.map(row => row.url)).size, 'No story appears twice').toBe(shown.length);
  for (const row of shown) {
    const source = approved.get(row.url);
    expect(source, 'Each card is a signed story').toBeDefined();
    expect(row).toMatchObject({ revision: source.revision_id, date: source.published_at, day: apDate(source.published_at) });
    expect(row.title.length).toBeGreaterThan(0);
  }
  // On the live site a Street View photo can sit on top of the described picture.
  const image = page.locator('.ed-lead img:not(.street-photo)'), street = page.locator('.ed-lead img.street-photo');
  if (await image.count()) {
    await expect(image).toHaveAttribute('alt', /.+/);
    await expect(page.locator('.ed-lead .credit')).toHaveText(/\S/);
    await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    for (const photo of await street.all()) expect(await photo.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  }
});

test('one type system loads: Archivo headlines, Inter text and no serif', async ({ page }) => {
  const remote = [];
  page.on('request', r => { if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) remote.push(r.url()); });
  for (const path of [readerHome, '/news/', '/search/', '/about/', '/site-brief/', '/research/', '/nearby/', '/fort-lauderdale/neighborhoods/']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    const result = await page.evaluate(async () => {
      await document.fonts.ready;
      const face = el => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '');
      const seen = [...document.querySelectorAll('main *')].filter(el => el.getClientRects().length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
      return { heads: [...new Set([...document.querySelectorAll('main :is(h1,h2)')].filter(el => el.getClientRects().length).map(face))],
        text: face(document.querySelector('main p')), other: [...new Set(seen.map(face))].filter(f => !['Archivo', 'Inter', 'IBM Plex Mono'].includes(f)),
        loaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, '')) };
    });
    expect(result.heads, path).toEqual(['Archivo']);
    expect(result.text, path).toBe('Inter');
    expect(result.other.filter(f => !/Helvetica|sans-serif/.test(f)), path).toEqual([]);
    expect(result.loaded, path).toEqual(expect.arrayContaining(['Archivo', 'Inter']));
    await expect(page.locator('link[rel="preload"][as="font"]')).toHaveCount(2);
  }
  expect(remote).toEqual([]);
});

test('filters reporting by signed place without switching permit service',async({page,request})=>{
  const rows=await approvedArticles(request);
  const target=rows.flatMap(a=>a.taxonomy||[]).find(t=>t.kind==='municipality' && t.slug==='hallandale-beach');
  await page.goto('/news/');
  const field=page.getByLabel('Filter by place');
  const cards=page.locator('.story-list article:visible');
  await expect(cards).toHaveCount(rows.length);
  if(!target || !rows.some(a=>a.taxonomy.some(t=>t.kind==='municipality' && t.slug==='fort-lauderdale')))return;
  await expect(field).toBeVisible();
  const visible=rows.filter(a=>a.taxonomy.some(t=>t.kind==='municipality' && t.slug===target.slug));
  await field.selectOption('broward/'+target.slug);
  await expect(cards).toHaveCount(visible.length);
  expect(await cards.locator('h3 a').evaluateAll(links=>links.map(a=>a.getAttribute('href')))).toEqual(visible.map(a=>a.canonical_path));
  await page.reload();
  await expect(cards).toHaveCount(visible.length);
  await field.selectOption('');
  await expect(cards).toHaveCount(rows.length);
  await page.goBack();
  await expect(cards).toHaveCount(visible.length);
  await page.goto('/search/');
  await expect(page.locator('#permits .scope')).toContainText('City of Fort Lauderdale');
});

const NAV = ['News', 'Newsletters', 'Site Brief'];
// The main button invites people to My Signal once it opens, and to the newsletter until then.
const JOIN = process.env.READER_MEMBERS_ACTIVE === 'true' ? 'Join My Signal — Free' : 'Get the free newsletter';
const TOOLS = ['Permit search', 'Property lookup', 'What’s nearby', 'Compare neighborhoods', 'Filing trends', 'Maps and records', 'Property values', 'Public meetings', 'Planning requests', 'Projects by stage', 'My Report'];
test('the menu fits every width and reaches every section by keyboard', async ({ page }) => {
  await page.goto(readerHome);
  await page.evaluate(() => document.fonts.ready);
  const head = page.locator('header.ed-head');
  for (const width of [320, 375, 390, 639, 640, 768, 1024, 1100, 1139, 1140, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 865 });
    const broken = await head.evaluate(el => {
      const edge = innerWidth - parseFloat(getComputedStyle(el).paddingRight); // Nothing runs past the page's own right edge.
      const parts = [...el.querySelectorAll('.ed-brand,.ed-pages>a,.ed-split>a,.ed-pages summary,.ed-find,.ed-sub,.ed-open')].filter(n => n.getClientRects().length);
      return parts.filter((n, i) => { const r = n.getBoundingClientRect(); return r.left < 0 || r.right > edge + 1 || n.getClientRects().length > 1 || (i > 0 && r.left + 1 < parts[i - 1].getBoundingClientRect().right); }).map(n => n.className + ' ' + n.innerText);
    });
    expect(broken, 'navigation at ' + width).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll at ' + width).toBe(true);
    if (width >= 1140) {
      await expect(head.locator('.ed-pages>a')).toHaveText(NAV);
      const drop = head.locator('.ed-drop'), label = drop.locator('summary');
      await label.focus();
      await page.keyboard.press('Enter');
      for (const name of TOOLS) await expect(drop.getByRole('link', { name: new RegExp('^' + name) })).toBeVisible();
      const box = await drop.locator('.ed-panel').boundingBox();
      expect(box.x >= 0 && box.x + box.width <= width, 'Intelligence menu at ' + width).toBe(true);
      await page.keyboard.press('Escape');
      await expect(drop.locator('.ed-panel')).toBeHidden();
      await expect(label).toBeFocused();
    }
    else await expect(head.locator('.ed-open')).toBeVisible();
    if (width >= 640) await expect(head.getByRole('link', { name: JOIN })).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = head.locator('.ed-open'), panel = page.locator('#ed-menu');
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.ed-close')).toBeFocused();
  for (const name of [...NAV, 'About', 'Intelligence', ...TOOLS, JOIN]) await expect(panel.getByRole('link', { name, exact: true })).toBeVisible();
  for (const link of await panel.locator('nav a').all()) expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  await panel.getByRole('link', { name: 'Permit search', exact: true }).click();
  await expect(page).toHaveURL(/\/search\/$/);
  await expect(page.locator('.bottom-nav')).toHaveCount(0);
});

test('Intelligence opens its main page, and its tools open by mouse or arrow', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(readerHome);
  const word = page.locator('.ed-split>a'), arrow = page.locator('.ed-drop summary'), tools = page.locator('.ed-panel');
  await expect(word).toHaveText('Intelligence');
  await word.hover();
  await expect(tools).toBeVisible();
  await tools.getByRole('link', { name: /^Property lookup/ }).hover();
  await page.waitForTimeout(500);
  await expect(tools).toBeVisible(); // Moving into the tools keeps them open.
  await page.mouse.move(700, 880);
  await expect(tools).toBeHidden();
  await arrow.hover();
  await expect(tools).toBeVisible();
  await arrow.click(); // Already open from the mouse. The click keeps it.
  await page.mouse.move(700, 880);
  await page.waitForTimeout(500);
  await expect(tools).toBeVisible();
  await arrow.click();
  await expect(tools).toBeHidden();
  await word.click();
  await expect(page).toHaveURL(/\/research\/$/);
  await expect(word).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Florida Signal Intelligence');
});

test('a reviewed aerial opens its area in Nearby without treating neighbors as confirmed story links', async ({page, request})=>{
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.SITE_BASE_URL || ''), 'Local reader artifact only');
  const places = require('../../publication-client/story_places.json');
  const approved = await approvedArticles(request);
  const selected = places['sw-29'];
  const story = approved.find(a=>a.article_id===selected.article && a.revision_id===selected.revision);
  test.skip(!story, 'No active SW 29th Avenue report');
  // An outage leaves selected planning records available and disclosed as a sample.
  await page.route('**/api/data-health', route=>route.fulfill({status:503,json:{}}));
  await page.setViewportSize({width:390,height:844});
  await page.goto(story.canonical_path);
  await page.locator('.view-nearby').click();
  await expect(page).toHaveURL(/\/nearby\/#view-sw-29$/);
  await expect(page.locator('#message')).toContainText('center of the aerial');
  await expect(page.locator('#origin')).toContainText(selected.area);
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#coverage')).toContainText('unavailable');
  await expect(page.locator('#message a')).toHaveAttribute('href',story.canonical_path);
  await page.locator('#message a').click();
  await expect(page.locator('article[data-article-id]')).toHaveAttribute('data-article-id',story.article_id);
  await page.goto('/nearby/#view-not-reviewed');
  await expect(page.locator('#message')).toContainText('no longer available');
  await expect(page.locator('#results')).toBeHidden();
});

test('a missing lead photo leaves the headline, date and link in place', async ({ page }) => {
  await page.goto(readerHome);
  const lead = page.locator('.ed-lead');
  if (!await lead.locator('img').count()) return;
  const title = await lead.locator('h2').innerText(), href = await lead.locator('a').first().getAttribute('href');
  // Every picture in the lead fails, however the browser chose it, Street View included.
  await page.route(url => /\/places\/|maps\.googleapis\.com/.test(url.href), route => route.abort());
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.reload();
    await expect(lead.locator('h2')).toHaveText(title);
    await expect(lead.locator('h2')).toBeVisible();
    await expect(lead.locator('a').first()).toHaveAttribute('href', href);
    await expect(lead.locator('time')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('the public entrance and the unlisted working homepage stay separate', async ({page,request})=>{
  test.skip(readerHome==='/', 'The launch cover is switched off.');
  for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:width===320?568:900});
    await page.goto('/');
    await expect(page.getByRole('heading',{level:1})).toHaveText('Coming soon.');
    await expect(page.locator('a[href^="/preview/"],article,form,nav')).toHaveCount(0);
    await expect(page.locator('a[href^="mailto:"]')).toHaveAttribute('href','mailto:desk@thefloridasignal.com');
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content',/Coming soon/);
    expect(await page.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all(Array.from(document.images,el=>el.decode()));
      return document.documentElement.scrollWidth<=innerWidth && Array.from(document.fonts).some(f=>f.family==='Archivo'&&f.status==='loaded');
    })).toBe(true);
  }
  for(const path of ['/sitemap.xml','/article-sitemap.xml','/news-sitemap.xml','/rss.xml']){
    const response=await request.get(path);
    expect(response.ok()).toBe(true);
    expect(await response.text()).not.toContain('/preview/');
  }
  await page.goto('/news/');
  await expect(page.locator('header .ed-brand')).toHaveAttribute('href','/');
  await expect(page.locator('header .ed-pages a[href="/search/"]')).toHaveCount(1);
  await page.goto(readerHome);
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content','noindex,nofollow');
  await expect(page.locator('#latest-intelligence')).toBeVisible();
  await page.locator('header .ed-pages a[href="/news/"]').click();
  await expect(page.locator('header .ed-brand')).toHaveAttribute('href',readerHome);
  await page.locator('header .ed-brand').click();
  await expect(page.locator('#latest-intelligence')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('body[data-coming-soon]')).toBeVisible();
});

test('every story and graphic in the release can be shared', async ({ page, request }) => {
  const stories = await page.goto('/news/').then(() => page.locator('.story-list a[href^="/news/fsa_"]').evaluateAll(links => [...new Set(links.map(a => a.getAttribute('href')))]));
  expect(stories.length).toBeGreaterThan(0);
  for (const path of stories) {
    const html = await (await request.get(path)).text();
    expect((html.match(/data-share="story"/g) || []).length, path).toBe(2);
    expect(html).toContain(`data-url="https://thefloridasignal.com${path}"`);
  }
  for (const slug of ['permits-by-type', 'new-construction', 'activity-map']) {
    await page.goto(`/graphics/${slug}/`);
    if (await page.getByRole('heading', { name: 'This graphic is being updated' }).count()) continue; // The city's file is late.
    const picture = await page.locator('.graphic-one img').getAttribute('src');
    expect(picture, 'the graphic itself, not the general card').toContain(`/share/edition/graphics-${slug}-`);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://thefloridasignal.com' + picture);
    expect((await request.get(picture)).status()).toBe(200);
  }
});
