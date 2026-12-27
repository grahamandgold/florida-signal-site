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
  page.on('request',r=>{if(r.resourceType()!=='font')calls.push(r.url());});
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
  await expect(page.locator('#map')).toBeVisible();
  await expect(list.locator('li')).toHaveCount(2);
  await expect(page.locator('#map svg g[role=button]')).toHaveCount(2);
  await expect(page.locator('.nb-roads text').first()).toBeAttached();
  expect((await page.locator('#map svg').boundingBox()).height).toBeGreaterThan(230);
  const ratio=await page.locator('#nb-base').evaluate(img=>img.offsetHeight/img.offsetWidth);
  expect(ratio).toBeGreaterThan(.93);
  expect(ratio).toBeLessThan(.95);
  await expect(list.locator('li').first().locator('a')).toHaveAttribute('href','/search/?field=permit_number&q=B');
  await page.locator('#map svg g[role=button]').first().press('Enter');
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
  // The street files are the same for every reader and come from this site, so they say nothing about where someone is.
  expect(calls.filter(u=>!/\/assets\/site-20261129\/road-(names|lines)\.json$/.test(u))).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
});

test('planning requests, FAA cases and reporting stay available when permits fail, with no county deeds',async({page})=>{
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
  const headers={'access-control-allow-origin':'*','access-control-expose-headers':'content-range'};
  const faa={asn:'2026-EXAMPLE',date_entered:day,lat:26.0986,lon:-80.1832,in_broward:true,structure_type:'CRANE'};
  await page.route('**/api/data-health',r=>r.fulfill({headers,json:{generated_at:new Date().toISOString(),sources:[
    {id:'broward',status:'delayed',event_through:day},{id:'property-transfer-snapshot',status:'current',event_through:day},
    {id:'supabase-sync',status:'current'},{id:'faa',status:'current'},{id:'permits',status:'error'}]}}));
  const held=[];await page.route('**/rest/v1/broward_property_transfer*',r=>{held.push(r.request().url());return r.abort();});
  await page.route('**/rest/v1/faa_oeaaa?*',r=>r.fulfill({headers:{...headers,'content-range':'0-1/2'},
    json:[faa,{...faa,asn:'OFFSHORE',lon:-78}]}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/nearby/');
  await expect(page.locator('#coverage')).toContainText('Permit filings unavailable');
  await page.locator('#example button').click();
  await expect(page.locator('#list li').first()).toBeVisible();
  await expect(page.locator('#area')).toContainText('Chula Vista Isles');
  if(signed){
    const links=await page.locator('#nb-reporting').evaluate(t=>t.content.querySelectorAll('[data-record="UDP-PDMR-26182"]').length);
    if(links)await expect(page.locator('#connections a')).toHaveCount(1);
  }
  await expect(page.getByRole('button',{name:/Deeds|Easements/})).toHaveCount(0);
  await page.getByRole('button',{name:'FAA cases 1'}).click();
  await expect(page.locator('#list')).toContainText('2026-EXAMPLE');
  await page.locator('#address').fill('504217100130');
  await page.locator('#matches button').first().click();
  await expect(page.locator('#list')).toContainText('UDP-PDMR-26182');
  expect(new URL(page.url()).search).toBe('');
  expect(held).toEqual([]);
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

test('Nearby is linked from the homepage, the record pages and Research',async({page,baseURL})=>{
  test.skip(!signed,'Run on signed preview only');
  await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(baseURL).origin?r.continue():r.abort());
  for(const route of [readerHome,'/research/','/search/','/fort-lauderdale/neighborhoods/']){
    await page.goto(route);
    await expect(page.locator('main a[href="/nearby/"]').first(),route).toBeVisible();
  }
  await page.goto(readerHome);
  await page.locator('main a[href="/nearby/"]').first().click();
  await expect(page.locator('#main h1')).toHaveText('What’s nearby?');
  await expect(page.locator('script[data-local-only]')).toHaveCount(1);
});

test('any Broward address opens a map with streets and road names, even with no filings nearby',async({page})=>{
  const sent=[],headers={'access-control-allow-origin':'*'};
  const parcel=(geometry,number='1500')=>({type:'Feature',geometry,properties:{SITUS_STREET_NUMBER:number,SITUS_STREET_DIRECTION:'E',SITUS_STREET_NAME:'LAS OLAS',SITUS_STREET_TYPE:'BLVD',FOLIO:'504211012220',SITUS_ZIP_CODE:'33301'}});
  await page.route('https://services.arcgis.com/**',r=>{
    const q=new URL(r.request().url()).searchParams;sent.push(q.get('where'));
    const shape={type:'Polygon',coordinates:[[[-80.1277,26.1192],[-80.1273,26.1192],[-80.1273,26.1188],[-80.1277,26.1188],[-80.1277,26.1192]]]};
    return r.fulfill({headers,json:{type:'FeatureCollection',features:/NUMBER='(99999|2001|1501)'|LIKE '999/.test(q.get('where'))?[]:[parcel(q.get('returnGeometry')==='true'?shape:null)]}});
  });
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:844});
    await page.goto('/nearby/');
    await expect(page.locator('#controls')).toBeVisible({timeout:25000});
    await page.locator('#address').pressSequentially('1500 East Las Olas');
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#map-key')).toContainText('1500 E LAS OLAS BLVD');
    // Record markers go first, so which streets get a name depends on the day's filings.
    await expect.poll(()=>page.locator('.nb-roads text').count()).toBeGreaterThan(5);
    await expect(page.locator('.nb-roads')).toContainText(/(NE|SE) \d+(st|nd|rd|th) (Ave|St)/);
    expect(await page.locator('#map svg>path').first().evaluate(p=>p.getTotalLength())).toBeGreaterThan(1000);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  }
  expect(sent[0]).toBe("SITUS_STREET_NUMBER='1500' AND SITUS_STREET_DIRECTION='E' AND SITUS_STREET_NAME LIKE 'LAS OLAS%'");
  await page.locator('#reset').click();
  // A condo tower the county lists without an address still opens, from the city's own permit records.
  await page.route('**/rest/v1/permits?*',r=>r.request().url().includes('ilike')?r.fulfill({headers,json:/2001/.test(r.request().url())?[{address:'2001 N OCEAN BLVD #1304',lat:26.154383,lon:-80.101852}]:[]}):r.fallback());
  await page.locator('#address').fill('2001 N Ocean Blvd');
  await expect(page.locator('#map-key')).toContainText('2001 N OCEAN BLVD');
  await page.locator('#reset').click();
  await page.locator('#address').fill('1501 E Las Olas Blvd');
  await expect(page.locator('#message')).toContainText('no lot at that exact address');
  await expect(page.locator('#matches button')).toHaveText(/1500 E LAS OLAS BLVD/);
  await page.locator('#reset').click();
  await page.locator('#address').fill('99999 Nowhere Rd');
  await expect(page.locator('#message')).toContainText('No Broward address matched');
});

test('the page holds its place while the records load',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(()=>{window.moved=0;new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)window.moved+=e.value;}).observe({type:'layout-shift',buffered:true});});
  await page.goto('/nearby/');
  await expect(page.locator('#coverage')).not.toHaveText(/Checking/,{timeout:20000});
  await page.waitForTimeout(500);
  expect(await page.evaluate(()=>window.moved)).toBeLessThan(.15);
});

test('a whole address opens itself, and never as a longer house number',async({page})=>{
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date()),headers={'access-control-allow-origin':'*'};
  const rows=[['A','1150 NE 2nd Ave',26.115],['B','347 N New River Dr E #906',26.118],['C','347 N New River Dr E #1201',26.118],['D','200 SE 17 St',26.10]]
    .map(([permit_number,address,lat])=>({permit_number,address,lat,lon:-80.14,applied_date:day,permit_type:'Application'}));
  await page.route('**/rest/v1/permits?*',r=>r.request().url().includes('ilike')?r.fulfill({headers,json:[]}):r.fulfill({json:rows,headers:{...headers,'content-range':'0-3/4','access-control-expose-headers':'content-range'}}));
  await page.route('**/api/data-health',r=>r.fulfill({json:{generated_at:new Date().toISOString(),sources:[{id:'permits',status:'current',event_through:day},{id:'supabase-sync',status:'current'}]},headers}));
  const shape={type:'Polygon',coordinates:[[[-80.1277,26.1192],[-80.1273,26.1192],[-80.1273,26.1188],[-80.1277,26.1188],[-80.1277,26.1192]]]},sent=[];
  await page.route('https://services.arcgis.com/**',r=>{const q=new URL(r.request().url()).searchParams;sent.push(q.get('where'));
    return r.fulfill({headers,json:{type:'FeatureCollection',features:[{type:'Feature',geometry:q.get('returnGeometry')==='true'?shape:null,properties:{SITUS_STREET_NUMBER:'150',SITUS_STREET_DIRECTION:'NE',SITUS_STREET_NAME:'2',SITUS_STREET_TYPE:'AVE',FOLIO:'504211012220',SITUS_ZIP_CODE:'33441'}}]}});});
  await page.goto('/nearby/');
  await expect(page.locator('#controls')).toBeVisible({timeout:25000});
  const input=page.locator('#address'),key=page.locator('#map-key');
  await input.fill('150 NE 2nd Ave');
  await expect(key).toContainText('150 NE 2 AVE');
  await expect(key).not.toContainText('1150');
  // Two units, one building: open the building without asking, and without the county.
  const before=sent.length;
  await page.locator('#reset').click();
  await input.fill('347 N New River Drive East');
  await expect(key).toContainText('347 N New River Dr E');
  await expect(key).not.toContainText('#');
  expect(sent.length).toBe(before);
  // Still typing: SE 1 may turn into SE 17th St, so only offer it.
  await page.locator('#reset').click();
  await input.fill('200 SE 1');
  await expect(page.locator('#matches button').first()).toBeVisible();
  await page.waitForTimeout(1300);
  await expect(page.locator('#map')).toBeHidden();
});
