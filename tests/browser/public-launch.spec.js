const {test,expect}=require('./fixtures');
test('map searches open the full map where record results remain visible',async({page})=>{
  await page.goto('/map/');
  await page.getByRole('searchbox',{name:'Search the public field map',exact:true}).fill('San Marco');
  await page.getByRole('button',{name:'Search full field map',exact:true}).click();
  await expect(page).toHaveURL(/\/fort-lauderdale\/neighborhoods\/\?q=/);
  expect(new URL(page.url()).searchParams.get('q')).toBe('San Marco');
  await expect(page.getByRole('region',{name:'Development record search',exact:true})).toBeVisible();
  expect(new URL(page.url()).searchParams.has('embed')).toBe(false);
});
test('news links to approved permanent articles and ignores unsolicited CMS drafts',async({page})=>{
  test.skip(Boolean(process.env.SITE_BASE_URL), 'Static shell fixture. The published reader has its own signed article checks.');
  await page.route('**/api/cms',r=>r.fulfill({json:{configured:true,connected:true,stories:[
    {id:'public',title:'Approved public brief',summary:'Source-linked public text',review_status:'approved',source_links:['https://example.com/record']},
    {id:'private',title:'Internal draft that must stay private',review_status:'draft',source_links:['https://example.com/record']}
  ]}}));
  await page.goto('/news/');
  const story=page.getByRole('link',{name:'Beachside Fire Station 13 could nearly double in size',exact:true});
  await expect(story).toBeVisible();
  await expect(story).toHaveAttribute('href','/news/fsa_01M8Q3HK18ADBA4739BWWFK08E/');
  await expect(page.locator('.published-news-row time').first()).toHaveText('Nov 30, 2026');
  await expect(page.locator('.published-news-row time').first()).not.toContainText(/ago|hours?|mins?/i);
  await expect(page.getByText('Approved public brief',{exact:true})).toHaveCount(0);
  await expect(page.getByText('Internal draft that must stay private',{exact:true})).toHaveCount(0);
  await story.click();
  const article=page.locator('article[data-article-id="fsa_01M8Q3HK18ADBA4739BWWFK08E"]');
  await expect(article).toHaveAttribute('data-revision-id','rev_01M8S4PX3M85R1E7YRHQY8TYPK');
  await expect(article).toHaveAttribute('data-content-hash','2588f9983b3d8d1d60e2f0b03560d91a84ce06d5207b791678626cb6603126ca');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href','https://thefloridasignal.com/news/fsa_01M8Q3HK18ADBA4739BWWFK08E/');
  await expect(article.locator('.article-photo img')).toHaveAttribute('src','/assets/editorial/97c8d3a2b3d22ecb9d89b5bf2df88a2d512f24e90d6aeb4d95c2cc4dbed3535c.jpg');
  await expect(article.locator('.article-photo figcaption')).toContainText('Photo: City of Fort Lauderdale');
  await expect(article.getByRole('heading',{name:'The source documents.',exact:true})).toBeVisible();
  await expect(article.locator('.source-trail a[href="https://legistar.granicus.com/FortLauderdale/attachments/0ec5bb78-c2ae-4da5-94f1-a5cd8348249f.docx"]')).toBeVisible();
  await expect(article.getByRole('button',{name:'Get the free newsletter →',exact:true})).toBeVisible();
});

test('homepage uses approved article links, dates and reader tools without private draft UI',async({page})=>{
  test.skip(Boolean(process.env.SITE_BASE_URL), 'Static shell fixture. The published reader has its own signed homepage checks.');
  await page.setViewportSize({width:390,height:844});await page.goto('/');
  const news=page.getByRole('region',{name:'Latest intelligence.',exact:true});
  await expect(news).toBeVisible();await expect(news.locator('article')).toHaveCount(4);
  await expect(news.locator('.home-news-photo img')).toBeVisible();
  await expect(news.locator('.home-news-photo figcaption')).toHaveText('Photo: City of Fort Lauderdale');
  await expect(news).not.toContainText(/\bdraft\b|\bprepared\b|\d+ (?:hours?|minutes?) ago/i);
  for(const time of await news.locator('time').all())await expect(time).toHaveText('Nov 30, 2026');
  for(const link of await news.locator('h3 a').all())await expect(link).toHaveAttribute('href',/^\/news\/fsa_[A-Z0-9]+\/$/);
  await expect(page.getByRole('region',{name:'Meetings and headlines',exact:true})).toBeVisible();
  await expect(page.locator('.header-account,a[href^="/my-signal"],[data-source-feeds],#source-health')).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
