const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { test, expect } = require('./fixtures');

test.skip(!process.env.SITE_BASE_URL, 'Requires a published reader or its built Pages artifact.');

async function approvedArticles(request) {
  const response = await request.get('/publication-state.json');
  expect(response.status()).toBe(200);
  const result = execFileSync(process.env.READER_TEST_PYTHON || 'python3', [
    path.join(__dirname, '../read_signed_articles.py')
  ], { input: await response.body(), encoding: 'utf8', maxBuffer: 12 * 1024 * 1024 });
  return JSON.parse(result);
}

async function checkCard(card, article) {
  const link = card.locator('h3 a');
  await expect(link).toHaveText(article.display_headline || article.headline);
  await expect(link).toHaveAttribute('href', article.canonical_path);
  const date = card.locator('time');
  await expect(date).toHaveAttribute('datetime', article.published_at);
  const displayDate = new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'America/New_York'
  }).format(new Date(article.published_at));
  await expect(date).toHaveText(displayDate);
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
  await expect(doc.getByRole('heading', { name: 'The source documents.', exact: true })).toBeVisible();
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
  await expect(doc.getByRole('button', { name: 'Get the free newsletter →', exact: true })).toBeVisible();
});

test('mobile homepage shows approved stories, dates, media and reader tools', async ({ page, request }) => {
  const articles = await approvedArticles(request);
  await rejectUnsolicitedNews(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const news = page.getByRole('region', { name: 'Latest stories', exact: true });
  await expect(news).toBeVisible();
  if (articles.length) {
    const cards = page.locator('.ed-lead,.ed-row');
    const selected = await cards.evaluateAll(nodes => nodes.map(el => ({
      url: el.querySelector('a').getAttribute('href'),
      revision: el.dataset.revisionId,
      date: el.querySelector('time').getAttribute('datetime'),
      title: el.querySelector('h1,.ed-h').textContent.trim()
    })));
    expect(selected.length).toBeGreaterThanOrEqual(1);
    expect(selected.length).toBeLessThanOrEqual(Math.min(6, articles.length));
    expect(new Set(selected.map(row => row.url)).size).toBe(selected.length);
    const approved = new Map(articles.map(a => [a.canonical_path, a]));
    for (const [index,row] of selected.entries()) {
      const source = approved.get(row.url);
      expect(source, 'Each card is a signed story').toBeDefined();
      expect(row.revision).toBe(source.revision_id);
      expect(row.date).toBe(source.published_at);
      expect(row.title.length).toBeGreaterThan(0);
      await expect(cards.nth(index)).toBeVisible();
    }
    const offer = page.locator('.ed-lead + .ed-offer');
    await expect(offer.locator('h2')).toHaveText("Follow early development plans in Fort Lauderdale.");
    const trial = offer.getByRole('link',{name:'Start two free weeks'});
    await expect(trial).toHaveAttribute('href',await page.locator('#newsletters .fs-primary').getAttribute('href'));
    await expect(trial).toBeVisible();
    await expect(page.locator('.ed-wire')).toHaveCount(1);
    await expect(page.locator('#broward-map .fs-coverage #ed-scroll a')).toHaveCount(4);
    await expect(page.locator('.ed-wire')).toBeHidden();
    await expect(news).not.toContainText(/archive/i);
    const lead = approved.get(selected[0].url);
    const image = page.locator('.ed-lead img');
    if (await image.count()) {
      const url = await image.getAttribute('src');
      if (url.endsWith('/two-lots.svg')) {
        expect(lead.revision_id).toBe('rev_01M8S6BF8VGAQ6TACMJGK4454B');
        await expect(page.locator('.ed-lead h1')).toHaveText('A $1.05 million deed. Nine days later, a plan for 38 townhouses.');
      } else {
        const media = lead.media.find(item => new URL(item.source_url).pathname === url);
        expect(media).toBeDefined();
        await expect(image).toHaveAttribute('alt', media.alt);
        if (media.credit) await expect(page.locator('.ed-lead .ed-credit')).toHaveText(media.credit);
      }
      await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    } else {
      await expect(page.locator('.ed-lead .ed-fallback')).toBeVisible();
    }
    await expect(page.locator('#fs-heat-sample')).toHaveText('Sample of up to 700 recent applications.');
    await expect(page.locator('.ed-key i')).toHaveCount(8);
    await expect(page.locator('.ed-open')).toBeVisible();
    await page.locator('.ed-open').click();
    await expect(page.locator('#ed-menu .ed-bill')).toContainText('Manage subscription');
    await expect(page.getByPlaceholder('Search an address')).toBeVisible();
    await expect(page.locator('#ed-menu .ed-bill')).toHaveAttribute('href', /^https:\/\/billing\.stripe\.com\/p\/login\//);
    await page.keyboard.press('Escape');
    await expect(page.locator('.ed-open')).toBeFocused();
    expect(await page.evaluate(async () => {
      await document.fonts.ready;
      const loaded = Array.from(document.fonts).filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, ''));
      return ['Archivo', 'Newsreader', 'IBM Plex Mono'].every(n => loaded.includes(n));
    })).toBe(true);
  } else {
    await expect(news).toContainText('Our first articles are in editorial review.');
  }
  await expect(page.locator('body')).not.toContainText(/Unsolicited (?:approved test story|private test draft)/);
  await expect(page.getByRole('region', { name: 'Meetings and headlines', exact: true })).toBeVisible();
  await expect(page.locator('.header-account,[data-source-feeds],#source-health,a[href^="/__editorial_review__"]')).toHaveCount(0);
  if (process.env.READER_MEMBERS_ACTIVE !== 'true') {
    await expect(page.locator('a[href^="/my-signal"]')).toHaveCount(0);
  }
  await expect(page.getByRole('region', { name: 'Website analytics', exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('filters reporting by signed place without switching permit service',async({page,request})=>{
  const rows=await approvedArticles(request);
  const target=rows.flatMap(a=>a.taxonomy||[]).find(t=>t.kind==='municipality' && t.slug==='hallandale-beach');
  await page.goto('/news/');
  const field=page.getByLabel('Reporting by place');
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
  await expect(page.locator('.page-intro')).toContainText('Fort Lauderdale permit applications');
});

test('keeps the reader navigation on one line and secondary sections in the menu',async({page})=>{
  await page.goto('/');
  await page.evaluate(()=>document.fonts.ready);
  const head=page.locator('header.ed-head');
  for(const width of [320,375,390,768,979,980,1024,1100,1101,1131,1200,1280,1300,1440,1510,1920]){
    await page.setViewportSize({width,height:865});
    const broken=await head.evaluate(el=>{
      const parts=[...el.querySelectorAll('.ed-pages a,.ed-sub,.ed-open,.ed-brand,.ed-find')].filter(n=>n.getClientRects().length);
      return parts.filter((n,i)=>{
        const rect=n.getBoundingClientRect();
        return rect.left<0||rect.right>innerWidth+1||i>0&&rect.left+1<parts[i-1].getBoundingClientRect().right||
          (n.matches('.ed-pages a,.ed-sub')&&n.getClientRects().length&&Array.from(n.childNodes).some(c=>{
            if(c.nodeType!==3||!c.textContent.trim())return false;
            const range=document.createRange();range.selectNodeContents(c);return range.getClientRects().length>1;
          }));
      }).map(n=>n.className+' '+n.innerText);
    });
    expect(broken,'navigation at '+width).toEqual([]);
    if(width>=980)await expect(head.locator('.ed-pages a')).toHaveText(['News','Records map','Nearby','Meetings','Newsletters']);
  }
  await head.locator('.ed-open').click();
  await expect(page.locator('#ed-menu a[href="/research/"]')).toBeVisible();
  await expect(page.locator('#ed-menu a[href="/about/"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(head.locator('.ed-open')).toBeFocused();
});
