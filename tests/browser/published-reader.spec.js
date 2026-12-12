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
  const news = page.getByRole('region', { name: 'Latest intelligence.', exact: true });
  await expect(news).toBeVisible();
  const cards = news.locator('article');
  await expect(cards).toHaveCount(Math.min(4, articles.length));
  if (articles.length) {
    // An approved story may be pinned. The remaining slots follow publication order.
    const href = await cards.first().locator('h3 a').getAttribute('href');
    const lead = articles.find(article => article.canonical_path === href);
    expect(lead, 'Featured article is in the signed publication').toBeDefined();
    const featured = [lead, ...articles.filter(article => article !== lead)].slice(0, 4);
    for (const [index, article] of featured.entries()) await checkCard(cards.nth(index), article);
    // The compact reader renders four cards and presents at most three on mobile.
    await expect(news.locator('article:visible')).toHaveCount(Math.min(3, featured.length));
    const photo = lead.media.find(media => media.role === 'photo');
    const leadPhoto = news.locator('.home-news-photo');
    await expect(leadPhoto).toHaveCount(photo ? 1 : 0);
    if (photo) {
      await expect(leadPhoto.locator('img')).toHaveAttribute('src', new URL(photo.source_url).pathname);
      if (photo.credit) await expect(leadPhoto.locator('figcaption')).toHaveText('Photo: ' + photo.credit);
    }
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
