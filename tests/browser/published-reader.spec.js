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
  await expect(page.locator('main .story-list :is(img,picture,figure), main .in-credit')).toHaveCount(0);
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
  await page.goto(readerHome);
  const news = page.getByRole('region', { name: 'Latest stories', exact: true });
  await expect(news).toBeVisible();
  if (articles.length) {
    const cards = page.locator('.ed-lead,.ed-row');
    await expect(page.locator('.ed-row :is(img,picture,figure), .ip-panel img, .ed-credit-row')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('Dates and credits with each story.');
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      const textOnly = await page.locator('.ed-row').evaluateAll(async rows => {
        await document.fonts.ready;
        return rows.every(row => {
          const title = row.querySelector('.ed-h');
          return title.clientWidth >= row.clientWidth - 2 && row.scrollWidth <= row.clientWidth + 1;
        });
      });
      expect(textOnly, 'Headlines fill the column at ' + width).toBe(true);
    }
    await page.setViewportSize({width:390,height:844});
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
      if (url.startsWith('/assets/site-20261129/places/')) {
        await expect(page.locator('.ed-lead .ed-credit')).toContainText(/Broward County Property Appraiser · 20[0-9]{2}/);
        const source = await page.request.get(lead.canonical_path);
        expect(await source.text()).toContain('src="'+url+'"');
        await expect(image).toHaveAttribute('alt', /.+/);
      } else {
        const media = lead.media.find(item => new URL(item.source_url).pathname === url);
        expect(media).toBeDefined();
        await expect(image).toHaveAttribute('alt', media.alt);
        if (media.credit) await expect(page.locator('.ed-lead .ed-credit')).toHaveText(media.credit);
      }
      await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    } else {
      expect(lead.taxonomy.some(t=>t.kind==='county' && t.slug==='broward')).toBe(false);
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
  await expect(page.locator('.page-intro')).toContainText('Fort Lauderdale permit applications');
});

test('keeps the reader navigation on one line and secondary sections in the menu',async({page})=>{
  await page.goto(readerHome);
  await page.evaluate(()=>document.fonts.ready);
  const head=page.locator('header.ed-head');
  for(const width of [320,375,390,768,979,980,1024,1100,1101,1131,1200,1280,1300,1440,1510,1920]){
    await page.setViewportSize({width,height:865});
    if (process.env.READER_MEMBERS_ACTIVE === 'true') {
      await expect(page.locator('.ed-account span')).toBeVisible();
    }
    const broken=await head.evaluate(el=>{
      const parts=[...el.querySelectorAll('.ed-pages a,.ed-sub,.ed-open,.ed-brand,.ed-find,.ed-account')].filter(n=>n.getClientRects().length);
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

test('Broward previews open by topic and stay connected to signed reporting and subscriptions',async ({page,request})=>{
  const approved = await approvedArticles(request);
  await page.goto(readerHome);
  const promo=page.locator('#intelligence');
  // Samples disappear when their reviewed story is withdrawn or corrected.
  const views = Object.values(require('../../publication-client/story_places.json'));
  const available = id=>views.some(v=>v.article===id && approved.some(a=>a.article_id===id&&a.revision_id===v.revision));
  const stories=views.filter(v=>['fsa_01M8Q3HK18Y6HKSVFWWPVEMTA3','fsa_01M8Q51CJ2D1DDRVZ16M1WSW1T'].includes(v.article)&&available(v.article));
  if(!stories.length) return expect(promo).toHaveCount(0);
  await expect(promo).toBeVisible();
  await expect(promo.locator('.ip-brand strong')).toHaveCSS('font-style','normal');
  await expect(promo.locator('small').first()).toHaveText('Broward County');
  await expect(promo.locator('#ip-content')).toBeHidden();
  for(const tab of await promo.getByRole('tab').all()){
    await tab.click();
    const panel=promo.getByRole('tabpanel');
    await expect(panel).toBeVisible();
    const url=await panel.getByText('Read the free story').getAttribute('href');
    const item=approved.find(a=>a.canonical_path===url);
    expect(stories.some(v=>v.article===item?.article_id)).toBe(true);
    const link=await panel.locator('.ip-action').getAttribute('href');
    const response=await request.get(link);
    expect(response.ok()).toBeTruthy();
    if(link.includes('#'))expect(await response.text()).toContain('id="'+link.split('#')[1]+'"');
    await expect(panel.locator('img')).toHaveCount(0);
    await expect(panel.locator('.ip-report b')).toHaveText(/\S/);
    await expect(panel.locator('.ip-mask')).toContainText('Full report for subscribers');
  }
  await page.keyboard.press('Escape');
  await expect(promo.locator('#ip-content')).toBeHidden();
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('.bottom-nav a[href="/nearby/"]')).toBeVisible();
  const toggle=promo.getByRole('button',{name:'Preview reports'});
  for(const width of [320,390,714,715,740,1024,1440]){
    await page.setViewportSize({width,height:844});
    const box=await promo.boundingBox();
    expect(box.width).toBe(width);
    if(width>=715) expect(box.height).toBeLessThan(80);
    const label=await promo.locator('.ip-brand').boundingBox();
    const action=await toggle.boundingBox();
    expect(action.x).toBeGreaterThanOrEqual(label.x+label.width);
    expect(Math.abs(action.y+action.height/2-label.y-label.height/2)).toBeLessThan(3);
    expect((await promo.getByRole('tab').first().boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({width:390,height:844});
  await toggle.click();
  await expect(promo.getByRole('tabpanel')).toBeVisible();
  await promo.getByRole('button',{name:'Close preview'}).click();
  await expect(promo.locator('#ip-content')).toBeHidden();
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

test('one mobile navigation reaches Nearby from reporting and keeps the account gate', async ({page,request})=>{
  const approved=await approvedArticles(request);
  test.skip(!approved.length,'The empty edition uses the default shell.');
  const member=process.env.READER_MEMBERS_ACTIVE==='true';
  await page.setViewportSize({width:390,height:844});
  const paths=[readerHome,'/news/',approved[0].canonical_path,'/nearby/'];
  if(member)paths.push('/my-signal/');
  for(const path of paths){
    await page.goto(path);
    await expect(page.locator('.bottom-nav a')).toHaveText(['Home','News','Nearby','Map','Search']);
    await expect(page.locator('.bottom-nav a[href="/nearby/"]')).toBeVisible();
    await expect(page.locator('.ed-tools-mobile')).toHaveCount(0);
    await expect(page.locator('.ed-account')).toHaveCount(member?1:0);
    if(member)await expect(page.locator('.ed-account span')).toBeVisible();
    if(path==='/nearby/')await expect(page.locator('.bottom-nav [aria-current]')).toHaveText('Nearby');
    if(path===readerHome)await expect(page.locator('#latest-intelligence [data-sponsor]')).toHaveCount(0);
  }
});

test('a failed lead image gives the space back to the headline and reporting',async({page})=>{
  await page.goto(readerHome);
  const lead=page.locator('.ed-lead');
  if (!await lead.locator('img').count()) return;
  const href=await lead.locator('a').getAttribute('href');
  const title=await lead.locator('h1').innerText();
  const image=await lead.locator('img').getAttribute('src');
  await page.route(new URL(image,page.url()).href,route=>route.abort());
  await page.reload();
  await expect(lead).toHaveAttribute('data-image','text');
  for(const width of [390,1440]){
    await page.setViewportSize({width,height:844});
    await expect(lead.locator('.ed-visual')).toBeHidden();
    if((await lead.locator('.ed-title p').textContent()).trim()){
      await expect(lead.locator('.ed-title p')).toBeVisible();
    }
    await expect(lead.locator('h1')).toHaveText(title);
    await expect(lead.locator('a')).toHaveAttribute('href',href);
    await expect(lead.locator('time')).toBeVisible();
    await expect(page.locator('.ed-lead + .ed-offer')).toBeVisible();
  }
});

test('a compact phone lead keeps the full headline above the photo and summary',async({page})=>{
  await page.goto(readerHome);
  const lead=page.locator('.ed-lead');
  if (!await lead.locator('img').count()) return;
  // Exercise the small-photo template independently of today’s featured story.
  await lead.evaluate(card=>{
    card.dataset.image='compact';
    card.querySelector('h1').textContent='Beachside Fire Station 13 could nearly double in size';
    card.querySelector('.ed-title p').textContent='A replacement building could keep operating through extreme weather.';
    card.querySelector('.ed-credit').textContent='City of Fort Lauderdale';
  });
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [320,390,430]){
    await page.setViewportSize({width,height:844});
    const [box,head,art,copy]=await Promise.all([lead,lead.locator('h1'),lead.locator('.ed-visual'),lead.locator('.ed-title p')].map(l=>l.boundingBox()));
    expect(head.width).toBeCloseTo(box.width,0);
    expect(art.y).toBeGreaterThanOrEqual(head.y+head.height);
    expect(Math.abs(art.y-copy.y)).toBeLessThan(2);
    expect(art.x+art.width).toBeLessThan(copy.x);
    expect(copy.x+copy.width).toBeLessThanOrEqual(width);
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
  await expect(page.locator('header .ed-pages a[href="/map/"]')).toHaveCount(1);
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
