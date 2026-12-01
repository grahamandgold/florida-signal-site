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
  await expect(article).toHaveAttribute('data-revision-id','rev_01M8QT8PQ0MZGNP7BQTHHVNJ9A');
  await expect(article).toHaveAttribute('data-content-hash','7057aaac21a741b8bf502383f5b8067cfd06102627a7017c4b359282432ddd78');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href','https://thefloridasignal.com/news/fsa_01M8Q3HK18ADBA4739BWWFK08E/');
  await expect(article.getByRole('heading',{name:'The source documents.',exact:true})).toBeVisible();
  await expect(article.getByRole('button',{name:'Get the free newsletter →',exact:true})).toBeVisible();
});

test('homepage uses approved article links, dates and reader tools without private draft UI',async({page})=>{
  await page.setViewportSize({width:390,height:844});await page.goto('/');
  const news=page.getByRole('region',{name:'Latest intelligence.',exact:true});
  await expect(news).toBeVisible();await expect(news.locator('article')).toHaveCount(4);
  await expect(news).not.toContainText(/\bdraft\b|\bprepared\b|\d+ (?:hours?|minutes?) ago/i);
  for(const time of await news.locator('time').all())await expect(time).toHaveText('Nov 30, 2026');
  for(const link of await news.locator('h3 a').all())await expect(link).toHaveAttribute('href',/^\/news\/fsa_[A-Z0-9]+\/$/);
  await expect(page.getByRole('region',{name:'Meetings and headlines',exact:true})).toBeVisible();
  await expect(page.locator('.header-account,a[href^="/my-signal"],[data-source-feeds],#source-health')).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
