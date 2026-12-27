const { test, expect } = require("./fixtures");

// Exercise real Leaflet rendering without downloading provider tiles or changing
// public records. CARTO's key-required image is HTTP 200, not a tileerror.
async function mockMapSources(page, options = {}) {
  const date = new Date().toISOString().slice(0, 10);
  const record = {
    permit_number: "MAP-TEST-1", address: "100 TEST STREET", applied_date: date,
    last_seen_at: date + "T12:00:00Z", lat: 26.129, lon: -80.144,
    permit_type: "Commercial", description: "Map regression fixture", valuation: 500000
  };
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith("/dashboard_cache")
      ? [{ payload: { stats: { permits_total: 1, p_geo: 1 } }, updated_at: date }]
      : path.endsWith("/permits")
        ? (new URL(route.request().url()).searchParams.has("valuation")
          ? options.featuredRecords || [record] : options.mappedRecords || [record])
        : [];
    await route.fulfill({ json: body, headers: { "content-range": "0-0/1" } });
  });
  await page.route("**/arcgis/rest/**", (route) => route.fulfill({ json: { type: "FeatureCollection", features: [] } }));
  await page.route("**/api/**", (route) => route.fulfill({ json: {
    sources: [], stories: [], meetings: [], items: [], configured: false,
    storm_watch: "off", rooms_watched: 0, packets_posted: 0, properties_cleared: 0
  } }));
  await page.route(/https:\/\/(?:[^/]*basemaps\.cartocdn\.com|tile\.openstreetmap\.org)\//, (route) => {
    const carto = new URL(route.request().url()).hostname.endsWith("cartocdn.com");
    return route.fulfill({ contentType: "image/svg+xml", body:
      '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#eee"/><text x="10" y="100">' +
      (carto ? "API KEY REQUIRED" : "Test basemap tile") + '</text></svg>'
    });
  });
}

const located = {
  permit_number: "LOCATED-1", address: "100 TEST STREET", applied_date: new Date().toISOString().slice(0, 10),
  lat: 26.129, lon: -80.144, permit_type: "Commercial", valuation: 500000
};

const FIELD='/fort-lauderdale/neighborhoods/?embed=map';

test("the field map initializes before the first current-month permit arrives", async ({page})=>{
  await mockMapSources(page,{mappedRecords:[],featuredRecords:[]});
  await page.setViewportSize({width:390,height:844});
  await page.goto("/fort-lauderdale/neighborhoods/");
  await expect(page.locator("#full-map.leaflet-container")).toBeAttached();
  await expect(page.locator("#full-map .leaflet-tile-loaded").first()).toBeAttached();
  await expect(page.locator("#full-map .leaflet-control-attribution")).toContainText("OpenStreetMap");
  await expect(page.locator("[data-signal-controls]")).not.toContainText("Loading Signals");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test("a long mobile record stays below the sticky header with its own scroll", async ({page}) => {
  await mockMapSources(page, {mappedRecords: [{...located,
    description: "A long public-record description. ".repeat(40)}]});
  await page.setViewportSize({width:390,height:844});
  await page.goto('/fort-lauderdale/neighborhoods/');
  const marker = page.getByRole('button',{name:'Open record: 100 Test Street · $500K+ declared',exact:true});
  await expect(marker).toBeVisible();
  // Readers can tap while the upper portion of the map has scrolled away.
  await page.locator('#full-map').evaluate(map => window.scrollTo(0, scrollY + map.getBoundingClientRect().top + 100));
  await marker.click();
  const popup = page.locator('#full-map .leaflet-popup-content-wrapper');
  await expect(popup).toBeVisible();
  await expect.poll(async () => {
    const box = await popup.boundingBox();
    const header = await page.locator('.site-header').boundingBox();
    return box.y >= header.y + header.height && box.y + box.height < 844;
  }).toBe(true);
  await expect(page.locator('.full-map-canvas .map-publish-tools--map')).toBeHidden();
  const content = page.locator('#full-map .leaflet-popup-content');
  expect(await content.evaluate(node => getComputedStyle(node).overflowY)).toBe('auto');
  await page.getByRole('button',{name:'Close popup',exact:true}).click();
  await expect(popup).toBeHidden();
  const tools=page.locator('.full-map-canvas .map-publish-tools--map');
  await expect(tools).toBeVisible();
  if (await page.locator('body[data-inside="field"]').count()) {
    const frame=await page.locator('#full-map').boundingBox();
    const share=await tools.boundingBox();
    expect(share.y).toBeGreaterThanOrEqual(frame.y+frame.height-1);
    expect(Math.abs(2*frame.x+frame.width-390)).toBeLessThan(3);
  }
});

test("the field map tries a slow source again, then says its records are missing",async({page})=>{
  await mockMapSources(page);
  await page.setViewportSize({width:390,height:844});
  let attempts=0;
  await page.route('**/rest/v1/fdep_erp?**',route=>{
    const params = new URL(route.request().url()).searchParams;
    if(params.get('limit')!=='600')return route.fallback();
    expect(params.get('order')).toBe('received_date.desc.nullslast,objectid.asc');
    attempts++;
    return route.fulfill({status:500,json:{code:'57014'}});
  });
  await page.goto(FIELD);
  await expect(page.locator('[data-signal-controls]')).toContainText(/unavailable/i,{timeout:20000});
  await page.waitForTimeout(700);
  expect(attempts).toBe(2);
});

test("the field map never asks for held county deed records",async({page})=>{
  await mockMapSources(page);
  const asked=[];page.on('request',r=>{if(/property_transfer|easement|clerk/.test(r.url()))asked.push(r.url());});
  await page.goto(FIELD);
  await expect(page.locator('#full-map .fs-record-marker').first()).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/Property transfers|Easements/);
  expect(asked).toEqual([]);
});


async function pinPosition(pin) {
  return pin.evaluate(el => {
    const map = el.closest('#full-map').getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return [rect.left + rect.width / 2 - map.left, rect.top + rect.height / 2 - map.top];
  });
}

for (const stage of ['initial load','zoom refresh']) {
  test('the selected record and map position survive ' + stage, async ({page}) => {
    await mockMapSources(page);
    await page.setViewportSize({width:1440,height:960});
    let release, pending = false;
    const gate = new Promise(resolve => { release = resolve; });
    const first = stage === 'initial load';
    let requests = 0;
    await page.route('**/rest/v1/permits?**', async route => {
      if (new URL(route.request().url()).searchParams.get('limit') !== '600') return route.fallback();
      // An empty recent window makes the map look further back, so every early answer is empty.
      if (++requests !== 1 && first) return route.fulfill({json:[]});
      if (requests !== (first ? 1 : 2)) return route.fallback();
      pending = true;
      await gate;
      await route.fulfill(first ? {json:[]} : {status:500,json:{code:'unavailable'}});
    });
    const frame = page;
    const map = frame.locator('#full-map');
    const marker = map.locator('.fs-record-marker').first();
    const card = map.locator('.leaflet-popup-content');
    const selected = map.locator('.fs-active-pin');
    let point;
    try {
      await page.goto(FIELD);
      if (!first) {
        await expect.poll(() => requests).toBe(1);
        await expect(frame.locator('[data-signal-controls]')).not.toHaveAttribute('data-loading','1');
        await map.locator('.leaflet-control-zoom-in').click();
      }
      await expect.poll(() => pending).toBe(true);
      await expect(marker).toBeVisible();
      point = await pinPosition(marker);
      await marker.click();
      await expect(card).toContainText('MAP-TEST-1');
      await card.evaluate(el => el.dataset.opened = 'original');
    } finally { release(); }
    await expect(map.locator('.fs-record-marker')).toHaveCount(0);
    await expect(card).toHaveAttribute('data-opened','original');
    await expect(card).toBeVisible();
    await expect(selected).toHaveCount(1);
    expect(await pinPosition(selected)).toEqual(point);
    await map.getByRole('button',{name:'Close popup',exact:true}).click();
    await expect(selected).toHaveCount(0);
    await expect(card).toBeHidden();
  });
}

test.describe('record controls on a phone', () => {
  test.use({hasTouch:true,viewport:{width:390,height:844}});
  test('tap and keyboard open the card in place and Escape returns focus', async ({page}) => {
    await mockMapSources(page);
    await page.goto(FIELD);
    const frame = page;
    const map = frame.locator('#full-map');
    const marker = map.getByRole('button',{name:'Open record: 100 Test Street · $500K+ declared',exact:true});
    await expect(marker).toBeVisible();
    const position = await pinPosition(marker);
    await marker.tap();
    const card = map.locator('.leaflet-popup-content');
    await expect(card).toContainText('MAP-TEST-1');
    expect(await pinPosition(map.locator('.fs-active-pin'))).toEqual(position);
    const bounds = await map.boundingBox();
    const box = await map.locator('.leaflet-popup-content-wrapper').boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(bounds.y);
    expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height);
    await map.getByRole('button',{name:'Close popup',exact:true}).tap();
    await expect(card).toBeHidden();
    await marker.press('Enter');
    await expect(card).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(marker).toBeFocused();
  });
});

for (const timing of ['before', 'after']) {
test(`Escape returns to the same record when its initial marker is replaced ${timing} Escape`, async ({page}) => {
  await mockMapSources(page);
  await page.setViewportSize({width:390,height:844});
  let release,pending=false;
  const gate=new Promise(resolve=>{release=resolve});
  await page.route('**/rest/v1/permits?**',async route=>{
    if(new URL(route.request().url()).searchParams.get('limit')!=='600')return route.fallback();
    pending=true;
    await gate;
    return route.fallback();
  });
  const frame=page,map=frame.locator('#full-map');
  const marker=map.locator('.fs-record-marker'),card=map.locator('.leaflet-popup-content');
  try {
    await page.goto(FIELD);
    await expect.poll(()=>pending).toBe(true);
    await expect(marker).toHaveCount(1);
    await marker.evaluate(el=>el.dataset.initialMarker='yes');
    await marker.press('Enter');
    await expect(card).toBeFocused();
    if (timing === 'after') {
      await page.keyboard.press('Escape');
      await expect(marker).toBeFocused();
    }
  } finally { release(); }
  await expect(map.locator('[data-initial-marker]')).toHaveCount(0);
  await expect(marker).toBeVisible();
  if (timing === 'before') {
    await expect(card).toBeFocused();
    await page.keyboard.press('Escape');
  }
  await expect(card).toBeHidden();
  await expect(marker).toBeFocused();
});
}
