const {test,expect,readerHome}=require('./fixtures');
// Use fixed records on pull requests. The live page is verified separately after promotion.
const signed=!!process.env.SITE_BASE_URL;
test.skip(signed&&!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(process.env.SITE_BASE_URL),'No location scenarios against production');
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
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{value:true,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    window.simulateFix({coords:{latitude:26.115,longitude:-80.14,accuracy:25}});
  });
  await expect(list).toBeEmpty();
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
  expect((await page.locator('#map svg').boundingBox()).height).toBeGreaterThan(230);
  const ratio=await page.locator('#nb-base').evaluate(img=>img.offsetHeight/img.offsetWidth);
  expect(ratio).toBeGreaterThan(.93);
  expect(ratio).toBeLessThan(.95);
  await expect(list.locator('li').first().locator('a')).toHaveAttribute('href','/search/?field=permit_number&q=B');
  await page.locator('#map svg g').first().press('Enter');
  await expect(list.locator('li').first()).toBeFocused();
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

test('deeds, easements, plans, FAA cases and reporting stay distinct when permits fail',async({page})=>{
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
  const headers={'access-control-allow-origin':'*','access-control-expose-headers':'content-range'};
  const deed={instrument_number:'121239220',doc_type_code:'D',folio_canonical:'484306AB0040',address:'10 SW Test St',
    recording_date:day,latitude:26.0986,longitude:-80.1832,verified_flag:'V',
    verification_state:'VERIFIED',matched_parcel_count:1,linkage_method:'DIRECT_EXACT_FOLIO'};
  const faa={asn:'2026-EXAMPLE',date_entered:day,lat:26.0986,lon:-80.1832,in_broward:true,structure_type:'CRANE'};
  await page.route('**/api/data-health',r=>r.fulfill({headers,json:{generated_at:new Date().toISOString(),sources:[
    {id:'broward',status:'delayed',event_through:day},{id:'property-transfer-snapshot',status:'current',event_through:day},
    {id:'supabase-sync',status:'current'},{id:'faa',status:'current'},{id:'permits',status:'error'}]}}));
  await page.route('**/rest/v1/broward_property_transfer_current?*',r=>r.fulfill({headers:{...headers,'content-range':'0-1/2'},
    json:[deed,{...deed,instrument_number:'123456789',doc_type_code:'EAS'}]}));
  await page.route('**/rest/v1/faa_oeaaa?*',r=>r.fulfill({headers:{...headers,'content-range':'0-1/2'},
    json:[faa,{...faa,asn:'OFFSHORE',lon:-78}]}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/nearby/');
  await expect(page.locator('#coverage')).toContainText('delayed');
  await expect(page.locator('#coverage')).toContainText('Permit filings unavailable');
  await page.locator('#example button').click();
  await expect(page.locator('#list li')).toHaveCount(5);
  await expect(page.locator('#area')).toContainText('Chula Vista Isles');
  await expect(page.locator('#list')).toContainText('121188944');
  if(signed){
    const links=await page.locator('#nb-reporting').evaluate(t=>t.content.querySelectorAll('[data-record="UDP-PDMR-26182"]').length);
    if(links)await expect(page.locator('#connections a')).toHaveCount(1);
  }
  await page.getByRole('button',{name:'Easements 1'}).click();
  await expect(page.locator('#list li')).toHaveCount(1);
  await expect(page.locator('#list')).toContainText('123456789');
  await expect(page.locator('#connections')).toBeHidden();
  await page.getByRole('button',{name:'FAA cases 1'}).click();
  await expect(page.locator('#list')).toContainText('2026-EXAMPLE');
  await page.locator('#address').fill('504217100130');
  await page.locator('#matches button').first().click();
  await expect(page.locator('#list')).toContainText('UDP-PDMR-26182');
  expect(new URL(page.url()).search).toBe('');
});

test('expired or missing feeds never produce a false zero',async({page})=>{
  await page.route('**/api/data-health',r=>r.fulfill({headers:{'access-control-allow-origin':'*'},
    json:{generated_at:'2020-01-01T00:00:00Z',sources:[]}}));
  await page.route('**/broward-sample.json',r=>r.abort());
  const queries=[];
  page.on('request',r=>{if(r.url().includes('/rest/v1/'))queries.push(r.url());});
  await page.goto('/nearby/');
  await expect(page.locator('#coverage')).toContainText('couldn’t verify');
  await expect(page.locator('#controls')).toBeHidden();
  await expect(page.locator('#results')).toBeHidden();
  await expect(page.getByRole('button',{name:'Refresh records'})).toBeVisible();
  expect(queries).toEqual([]);
});

test('signed edition connects the homepage, menu, map and research to Nearby',async({page,baseURL})=>{
  test.skip(!signed,'Run on signed preview only');
  await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(baseURL).origin?r.continue():r.abort());
  for(const width of [320,390,980,1131,1280,1440]){
    await page.setViewportSize({width,height:850});
    await page.goto(readerHome);
    await expect(page.locator('.ed-tasks a[href="/nearby/"]')).toBeVisible();
    await expect(page.locator('#fs-map-text a[href="/nearby/"]')).toHaveCount(1);
    await page.evaluate(()=>document.fonts.ready);
    expect(await page.locator('.ed-head').evaluate(el=>el.scrollWidth<=innerWidth)).toBeTruthy();
    if(width>=980)await expect(page.locator('.ed-pages a[href="/nearby/"]')).toBeVisible();
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('.ed-open').click();
  await page.locator('#ed-menu a[href="/nearby/"]').click();
  await expect(page.locator('body')).toHaveAttribute('data-inside','nearby');
  await expect(page.locator('#main h1')).toHaveText('What’s nearby?');
  await expect(page.locator('script[data-local-only]')).toHaveCount(1);
  for(const route of ['/research/','/map/','/search/','/fort-lauderdale/neighborhoods/']){
    await page.goto(route);
    await expect(page.locator('main a[href="/nearby/"]').first()).toBeVisible();
  }
});
