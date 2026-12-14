const {test,expect}=require('./fixtures');
// Use fixed records on pull requests. The live page is verified separately after promotion.
test.skip(!!process.env.SITE_BASE_URL,'Use the candidate shell');
test('Nearby clears previous stops, handles GPS refusal and keeps searches local',async({page})=>{
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
  const rows=[['A','101 First Ave',26.115],['B','222 Second Ave',26.18],['C','230 Second Ave',26.19]]
    .map(([permit_number,address,lat])=>({permit_number,address,lat,lon:-80.14,applied_date:day,permit_type:'Application'}));
  await page.route('**/rest/v1/permits?*',route=>route.fulfill({json:rows,
    headers:{'content-range':'0-2/3','access-control-allow-origin':'*','access-control-expose-headers':'content-range'}}));
  await page.route('**/api/data-health',route=>route.fulfill({json:{generated_at:new Date().toISOString(),
    sources:[{id:'permits',status:'current',event_through:day},{id:'supabase-sync',status:'current'}]},
    headers:{'access-control-allow-origin':'*'}}));
  await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{
    getCurrentPosition:(ok,fail)=>{window.simulateFix=ok;window.deny=fail;}}}));
  await page.setViewportSize({width:360,height:800});
  await page.clock.install();
  await page.goto('/nearby/');
  await expect(page.locator('#controls')).toBeVisible();
  const calls=[];
  page.on('request',r=>calls.push(r.url()));
  const gps=page.locator('#gps'),input=page.locator('#address'),list=page.locator('#list');
  await gps.click();
  await page.evaluate(()=>window.deny());
  await expect(page.locator('#message')).toContainText('unavailable');
  await gps.click();
  await page.evaluate(()=>window.simulateFix({coords:{latitude:26.115,longitude:-80.14,accuracy:850}}));
  await expect(page.locator('#message')).toContainText('imprecise');
  await gps.click();
  await page.evaluate(()=>window.simulateFix({coords:{latitude:26.115,longitude:-80.14,accuracy:25}}));
  await expect(list).toContainText('First Ave');
  await gps.click();
  await input.fill('222');
  await page.locator('#matches button').first().click();
  await page.evaluate(()=>window.simulateFix({coords:{latitude:26.115,longitude:-80.14,accuracy:25}}));
  await expect(list).not.toContainText('First Ave');
  await expect(list).toContainText('222 Second');
  await expect(list.locator('li')).toHaveCount(1);
  await page.getByText('1 mi',{exact:true}).click();
  await page.locator('#switch').click();
  await expect(list.locator('li')).toHaveCount(2);
  await expect(page.locator('#map svg g')).toHaveCount(2);
  await page.locator('#reset').click();
  await expect(list).toBeEmpty();
  await expect(page.locator('#map svg')).toBeEmpty();
  await expect(input).toHaveValue('');
  await page.locator('#gps').click();
  await page.evaluate(()=>window.simulateFix({coords:{latitude:26.115,longitude:-80.14,accuracy:25}}));
  await page.clock.fastForward(31*60*1000);
  await expect(page.locator('#controls')).toBeHidden();
  await expect(list).toBeEmpty();
  await expect(page.locator('#coverage')).toContainText('expired');
  expect(calls).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
});
