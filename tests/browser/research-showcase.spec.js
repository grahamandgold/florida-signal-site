const {test,expect}=require('./fixtures');
test.beforeEach(async({page})=>{
  await page.route('**/fort-lauderdale/neighborhoods/?embed=map**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html><body><p>Map preview</p></body></html>'}));
});
test('promotes actual source totals and dated graphics on the Research page',async({page})=>{
  await page.route('**/rest/v1/dashboard_cache?**',r=>r.fulfill({json:[{updated_at:'2026-11-30T03:00:00Z',payload:{stats:{permits_total:158205,broward_docs:387309,p_parcel:123815,broward_fresh:'2026-11-20'},ptypes:[{t:'Structural Permit',n:11405}],valdist:[{b:'$500k–1M',n:25779}]}}]}));
  const healthRequests=[];page.on('request',r=>{if(r.url().includes('/api/data-health'))healthRequests.push(r.url());});
  await page.route('**/rest/v1/permits?**',r=>{const q=new URL(r.request().url()).searchParams;const date=(q.get('and')||q.get('applied_date')||'').match(/gte\.(\d{4}-\d{2}-\d{2})/);return r.fulfill({json:date?[{applied_date:date[1]},{applied_date:date[1]}]:[]});});
  await page.goto('/research/');
  // The finished page counts permits only. County recordings are held out of it.
  const finished=Boolean(process.env.SITE_BASE_URL);
  await expect(page.locator('[data-record-total]')).toHaveText(finished?'158,205':'545,514');
  if(finished)await expect(page.locator('main')).not.toContainText(/387,309|recorded instruments/i);
  await expect(page.locator('[data-feed-count],[data-source-feeds],.source-health')).toHaveCount(0);
  expect(healthRequests).toEqual([]);
  await expect(page.locator('[data-parcel-coverage]')).toHaveText('78%');
  await expect(page.locator('[data-application-total]')).toHaveText('2');
  await expect(page.locator('.research-day')).toHaveCount(14);
  if(!finished)await expect(page.locator('[data-recording-date]')).toContainText('Nov. 20, 2026');
  await expect(page.locator('main a',{hasText:finished?'Open the field map':'Open the full field map →'}).first()).toHaveAttribute('href','/fort-lauderdale/neighborhoods/');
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

test('value ranges, filing types and contractor totals have distinct accessible layouts',async({page})=>{
  test.skip(!process.env.SITE_BASE_URL, "Requires the signed reader build.");
  await page.route('**/rest/v1/dashboard_cache?**',r=>r.fulfill({json:[{
    updated_at:'2026-12-14T01:05:00Z',payload:{stats:{broward_fresh:'2026-12-08'},
      valdist:[{b:'<$250k',n:10},{b:'$250–500k',n:30}],
      ptypes:[{t:'Long filing type with a second line (document submittal)',n:240},{t:'Revision',n:75}],
      contractors:[{c:'Contractor A',n:20},{c:'Contractor B',n:7}]
    }
  }]}));
  const calls=[];
  await page.route('**/rest/v1/permits?**',r=>{
    calls.push(new URL(r.request().url()).searchParams.get('limit'));
    return r.fulfill({json:[]});
  });
  await page.goto('/research/?view=developers#today');
  await expect(page.locator('[data-snapshot-date]')).toContainText('All permit records on file, updated Dec. 13, 2026.');
  expect(calls).toContain('700');
  expect(calls).not.toContain('1');
  expect(calls).not.toContain('40');
  const ranges=page.getByRole('group',{name:'Property value ranges'});
  await expect(ranges.locator('[aria-pressed="true"]')).toContainText('$250K–$500K');
  await expect(page.locator('.ra-wheel b')).toHaveText('75.0%');
  const lower=ranges.getByRole('button',{name:/250K, 10 records/});
  await lower.focus();
  await page.keyboard.press('Enter');
  await expect(lower).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.ra-wheel b')).toHaveText('25.0%');
  await expect(page.locator('.ra-selected-count')).toHaveText('10');
  await expect(page.locator('.ra-types li')).toHaveCount(2);
  await expect(page.locator('#operator-board').getByRole('cell',{name:'20'})).toBeVisible();
  await expect(page.locator('.ra-top [data-field-brief-open]')).toBeVisible();
  for (const width of [320,390,909,1440]){
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(async()=>{
      await document.fonts.ready;
      const lines=[...document.querySelectorAll('.ra-types li i')].map(el=>el.getBoundingClientRect());
      return document.documentElement.scrollWidth<=innerWidth &&
        getComputedStyle(document.querySelector('.field-brief-launcher')).position!=='fixed' &&
        lines.every(line=>line.x===lines[0].x && line.width===lines[0].width);
    })).toBe(true);
  }
  await page.locator('.ra-top [data-field-brief-open]').click();
  await expect(page.locator('.field-brief-drawer')).toBeVisible();
});
