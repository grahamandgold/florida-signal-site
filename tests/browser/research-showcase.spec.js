const {test,expect}=require('./fixtures');
test.beforeEach(async({page})=>{
  await page.route('**/fort-lauderdale/neighborhoods/?embed=map**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html><body><p>Map preview</p></body></html>'}));
});
test('promotes actual source totals and dated graphics on the Research page',async({page})=>{
  await page.route('**/rest/v1/dashboard_cache?**',r=>r.fulfill({json:[{updated_at:'2026-11-30T03:00:00Z',payload:{stats:{permits_total:158205,broward_docs:387309,p_parcel:123815,broward_fresh:'2026-11-20'},ptypes:[{t:'Structural Permit',n:11405}],valdist:[{b:'$500k–1M',n:25779}]}}]}));
  await page.route('**/api/data-health',r=>r.fulfill({json:{sources:[{id:'permits',status:'current'},{id:'broward',status:'stale'},{id:'supabase-sync',status:'current'}]}}));
  await page.route('**/rest/v1/permits?**',r=>{const q=new URL(r.request().url()).searchParams;const date=(q.get('and')||'').match(/gte\.(\d{4}-\d{2}-\d{2})/);return r.fulfill({json:date?[{applied_date:date[1]},{applied_date:date[1]}]:[]});});
  await page.goto('/research/');await page.getByRole('button',{name:'Only essential',exact:true}).click();
  await expect(page.locator('[data-record-total]')).toHaveText('545,514');
  await expect(page.locator('[data-feed-count]').first()).toHaveText('2');
  await expect(page.locator('[data-parcel-coverage]')).toHaveText('78%');
  await expect(page.locator('[data-application-total]')).toHaveText('2');
  await expect(page.locator('.research-day')).toHaveCount(14);
  await expect(page.locator('[data-recording-date]')).toContainText('Nov 20, 2026');
  await expect(page.getByRole('link',{name:'Open the full field map →',exact:true})).toHaveAttribute('href','/fort-lauderdale/neighborhoods/');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('unavailable sources remain unavailable rather than fabricated zero activity',async({page})=>{
  await page.route('**/rest/v1/dashboard_cache?**',r=>r.fulfill({status:503,json:{}}));
  await page.route('**/rest/v1/permits?**',r=>r.fulfill({status:503,json:{}}));
  await page.route('**/api/data-health',r=>r.fulfill({status:503,json:{}}));
  await page.goto('/research/');
  await expect(page.locator('[data-application-unit]')).toHaveText('Source check needed');
  await expect(page.locator('[data-record-total]')).toHaveText('—');
  await expect(page.locator('[data-snapshot-date]')).toContainText('temporarily unavailable');
  await expect(page.locator('[data-application-chart]')).toContainText('check the source');
  await expect(page.locator('[data-application-chart]')).toHaveAttribute('aria-label','Application data unavailable');
});
