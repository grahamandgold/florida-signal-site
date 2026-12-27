const { test, expect, readerHome } = require("./fixtures");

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

test("missing coordinates do not create zero-point pins or inflate mapped counts", async ({ page }) => {
  await mockMapSources(page, { featuredRecords: [
    { ...located, permit_number: "NULL-1", address: "NULL LOCATION", lat: null, lon: null },
    { ...located, permit_number: "EMPTY-1", address: "BLANK LOCATION", lat: "", lon: " " },
    { ...located, permit_number: "BOOLEAN-1", address: "INVALID LOCATION", lat: false, lon: false },
    located
  ] });
  await page.goto("/fort-lauderdale/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#signals-window")).toContainText(". 1 on the map.");
  await expect(page.locator("#signal-spotlight-title")).toHaveText("100 Test Street");
  const tile = page.locator("#signal-spotlight-map .leaflet-tile-loaded").first();
  await expect(tile).toBeAttached();
  await expect.poll(async () => {
    const urls = await page.locator("#signal-spotlight-map .leaflet-tile-loaded").evaluateAll(images => images.map(image => image.src));
    return Math.max(...urls.map(url => Number(new URL(url).pathname.split("/")[1])));
  }).toBe(14);
});

test("unlocated featured filings fall back to the real mapped sample", async ({ page }) => {
  await mockMapSources(page, { featuredRecords: [{ ...located, address: "UNMAPPED FEATURE", lat: null, lon: null }] });
  await page.goto("/fort-lauderdale/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#signal-spotlight-title")).toHaveText("100 Test Street");
  await expect(page.locator("#signals-window")).toContainText(". 1 on the map.");
});

const cases = [
  { name: "homepage filing spotlight", route: "/fort-lauderdale/", map: "#signal-spotlight-map" },
  { name: "Data Room", route: "/fort-lauderdale/graphics/", map: "#data-room-map" },
  { name: "agenda reconnaissance", route: "/fort-lauderdale/meetings/", map: "#agenda-recon-map" },
  { name: "mobile field view", route: "/fort-lauderdale/", map: "#mobile-field-map", mobile: true }
];

for (const scenario of cases) {
  test(`${scenario.name} renders a usable keyless basemap with attribution`, async ({ page }) => {
    if (scenario.mobile) await page.setViewportSize({ width: 390, height: 844 });
    await mockMapSources(page);
    // The agenda map appears only when a checked property is ready to show.
    if (scenario.map === "#agenda-recon-map") await page.route("**/api/agenda-recon*", route => route.fulfill({ json: { items: [{ lat: 26.129, lon: -80.144, item_number: "1", property_address: "100 Test Street", meeting_title: "Test board", meeting_date: "2026-12-26", source_url: "https://fortlauderdale.legistar.com/" }] } }));
    await page.goto(scenario.route, { waitUntil: "domcontentloaded" });
    if (scenario.mobile) await page.locator("[data-mobile-field-toggle]").click();
    const map = page.locator(scenario.map);
    await expect(map.locator(".leaflet-tile-loaded").first()).toBeAttached({ timeout: 15000 });
    const tiles = await map.locator(".leaflet-tile").evaluateAll((images) => images.map((image) => image.src));
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      const url = new URL(tile);
      expect(url.origin).toBe("https://tile.openstreetmap.org");
      expect(url.pathname).toMatch(/^\/\d+\/\d+\/\d+\.png$/);
      expect(Number(url.pathname.split("/")[1])).toBeLessThanOrEqual(19);
    }
    await expect(map.locator('.leaflet-control-attribution a[href="https://www.openstreetmap.org/copyright"]')).toBeVisible();
    await expect(map.locator(".leaflet-control-attribution")).toContainText("contributors");
  });
}

// A new calendar month can have no current-month permits yet. The field map
// must still initialize so its independent Signals query and overlays can run.
test("the field map initializes before the first current-month permit arrives", async ({page})=>{
  await mockMapSources(page,{mappedRecords:[],featuredRecords:[]});
  await page.setViewportSize({width:390,height:844});
  await page.goto("/fort-lauderdale/neighborhoods/");
  await expect(page.locator("#full-map.leaflet-container")).toBeAttached();
  await expect(page.locator("#full-map .leaflet-tile-loaded").first()).toBeAttached();
  await expect(page.locator("[data-signal-controls]")).not.toContainText("Loading Signals");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test("an empty current-month sample does not leave a connecting carousel",async({page})=>{
  await mockMapSources(page,{mappedRecords:[],featuredRecords:[]});
  await page.setViewportSize({width:390,height:844});await page.goto("/fort-lauderdale/");
  await expect(page.locator(".mobile-live-rail")).toHaveCount(0);
  await expect(page.locator("#live-bar-story")).not.toContainText("connecting");
  await expect(page.locator("#signal-list")).toContainText("Read the latest reporting");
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

test("homepage starts on Records and toggles the labelled permit sample without a valuation tab", async ({ page }) => {
  await mockMapSources(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(readerHome);
  const group = page.getByRole("group", {name: "Map views"});
  const records = group.getByRole("button", {name:"Records", exact:true});
  const heat = group.getByRole("button", {name:"Permit heat", exact:true});
  const frame = page.frameLocator("#fs-record-map");
  await group.scrollIntoViewIfNeeded();
  await expect(group.getByRole("button")).toHaveCount(2);
  await expect(records).toHaveAttribute("aria-pressed", "true");
  await expect(heat).toHaveAttribute("aria-pressed", "false");
  await expect(heat).toHaveAccessibleDescription("Sample of up to 700 recent applications.");
  await expect(group.getByText("Sample of up to 700 recent applications.", {exact:true})).toBeVisible();
  await expect(page.locator(".fs-heat-info")).toBeHidden();
  await expect(heat).toBeEnabled({timeout:15000});
  await expect(page.locator("#fs-town option")).toHaveCount(32);
  await expect(frame.locator("#full-map .map-signal-control")).toBeHidden();
  await expect(frame.locator("#full-map .leaflet-control-attribution")).toBeVisible();
  await heat.focus();
  await page.keyboard.press("Enter");
  await expect(heat).toHaveAttribute("aria-pressed", "true");
  await expect(records).toHaveAttribute("aria-pressed", "false");
  await expect(frame.locator(".leaflet-heatmap-layer")).toBeVisible();
  await expect(page.locator(".fs-heat-info [role=status]")).toContainText("1 mapped application in view");
  await expect(page.locator(".fs-heat-info")).not.toContainText("$500");
  await records.click();
  await expect(frame.locator(".leaflet-heatmap-layer")).toHaveCount(0);
  await expect(page.locator(".fs-heat-info")).toBeHidden();
  await expect(records).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".fs-record-help")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Records discloses partial sources and restores the hint on recovery", async ({ page }) => {
  await mockMapSources(page);
  let fail = true;
  await page.route("**/rest/v1/permits?**", route => {
    const query = new URL(route.request().url()).searchParams;
    if (fail && query.has("or") && query.get("limit") === "600") {
      return route.fulfill({status:500,json:{message:"Unavailable test fixture"}});
    }
    return route.fallback();
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto(readerHome);
  const hint = page.locator(".fs-record-help");
  await page.locator('.fs-map-jump, [data-edition] .bottom-nav a[href="/map/"]').click();
  const edition = await page.locator('.ed-top').count();
  await expect(hint).toContainText(edition ? 'Permits unavailable. Dated sample through Dec 12, 2026.' : "Records may be missing.", {timeout:15000});
  await expect(hint).toBeInViewport({ratio:1});
  const warning = await hint.boundingBox();
  const recordsFrame = await page.locator('#fs-record-map').boundingBox();
  expect(warning.y + warning.height).toBeLessThanOrEqual(recordsFrame.y);
  await page.locator('[data-mode="all"]').click();
  await expect(hint).toBeHidden();
  await expect(page.locator(".fs-heat-info [role=status]")).toContainText("1 mapped application in view");
  await page.locator('[data-mode="records"]').click();
  await expect(hint).toBeVisible();
  fail = false;
  await page.locator("#fs-town").selectOption({label:"Oakland Park"});
  await expect(hint).toContainText("Numbers group nearby records.", {timeout:10000});
  await expect(hint).not.toContainText(/Records may be missing|unavailable/);
});

test("Dated selections stay separate from live records and expose a keyboard list", async({page})=>{
  await mockMapSources(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto(readerHome);
  await page.locator('.fs-map-jump, [data-edition] .bottom-nav a[href="/map/"]').click();
  const edition=page.locator('#fs-edition');
  await expect(edition).toBeVisible({timeout:15000});
  await expect(edition).toHaveValue('live');
  await edition.selectOption('planning');
  await expect(page.locator('#fs-scope')).toContainText('Fort Lauderdale');
  const pick=page.locator('#fs-list');
  await pick.focus();
  await pick.press('Enter');
  const list=page.locator('#fs-findings');
  await list.getByRole('button',{name:/6000 N FEDERAL/i}).click();
  await expect(list).toContainText('345 units');
  await expect(list).toContainText('615,000 sq ft');
  await expect(list.locator('code')).toHaveText('UDP-PDMR-26181');
  await expect(list.getByText('City request',{exact:false})).toHaveAttribute('href',/^https:\/\/aca-prod\.accela\.com\/FTL\//);
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(edition).toBeFocused();
  await edition.selectOption('money');
  await pick.click();
  await expect(list.locator('li')).toHaveCount(2);
  await list.getByRole('button',{name:/1769 SW/}).click();
  await expect(list).toContainText('783,750');
  await expect(page.locator('#broward-map')).toHaveAttribute('aria-modal','true');
  const frame=page.frameLocator('#fs-record-map');
  await expect(frame.locator('.fs-selected')).toHaveCount(1);
  await expect(frame.locator('.fs-selected')).toBeInViewport({ratio:1});
  await expect(page.locator('.bottom-nav')).toBeHidden();
  await expect(list).toContainText('121188944');
  await edition.selectOption('early');
  await pick.click();
  await list.getByRole('button',{name:/Holy Cross/}).click();
  await expect(list.locator('a')).toHaveCount(3);
  await edition.selectOption('live');
  await expect(edition).toHaveValue('live');
  await expect(list).toBeHidden();
  if (await page.locator('.ed-top').count()) {
    await expect(page.locator('.ed-show')).toBeVisible();
    await page.locator('.ed-show').click();
    await expect(page.locator('.ed-key')).toBeVisible();
  } else await expect(page.locator('.fs-record-help')).toBeVisible();
});

test("Embedded map retries a statement timeout once and preserves a persistent warning",async({page})=>{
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
  await page.goto(readerHome);
  await page.locator('.fs-map-jump, [data-edition] .bottom-nav a[href="/map/"]').click();
  const edition = await page.locator('.ed-top').count();
  await expect(page.locator('.fs-record-help')).toContainText(edition ? 'Environmental filings unavailable. Last load unknown.' : 'Records may be missing',{timeout:15000});
  await page.waitForTimeout(700);
  expect(attempts).toBe(2);
});

test('A recovered timeout shows the correct record and dated panels fit the desktop',async({page})=>{
  await mockMapSources(page);
  await page.setViewportSize({width:1440,height:960});
  let tries=0;
  await page.route('**/rest/v1/permits?**',route=>{
    const q=new URL(route.request().url()).searchParams;
    if(q.get('limit')!=='600')return route.fallback();
    tries++;
    if(tries===1)return route.fulfill({status:500,json:{code:'57014'}});
    return route.fallback();
  });
  await page.goto(readerHome);
  await page.locator('.fs-map-open, .ed-pages a[href="#broward-map"]').click();
  await expect.poll(()=>tries,{timeout:12000}).toBe(2);
  await expect(page.locator('.fs-record-help')).not.toContainText('missing');
  const edition=page.locator('#fs-edition');
  await page.locator('[data-mode=all]').click();
  await edition.selectOption('money');
  await expect(page.locator('[data-mode=all]')).toHaveAttribute('aria-pressed','false');
  await page.locator('#fs-list').click();
  await page.locator('#fs-findings li button').filter({hasText:/1769 SW/}).click();
  const view=await page.locator('#fs-record-map').boundingBox();
  const panel=await page.locator('#fs-findings').boundingBox();
  expect(panel.x).toBeGreaterThanOrEqual(view.x+view.width);
  expect(Math.abs(panel.y-view.y)).toBeLessThan(2);
  await expect(page.locator('#fs-findings')).toContainText('Oct. 30, 2026');
  await expect(page.locator('#fs-findings')).toContainText('Nov 4, 2026');
  await expect(page.locator('[data-mode=all]')).toBeHidden();
  await expect(edition.locator('optgroup')).toHaveCount(3);
  expect(await edition.locator('optgroup').evaluateAll(xs=>xs.map(x=>x.label))).toEqual(['Record layers','Dated samples','Dated stories']);
  await expect(edition.locator('option[value="live"]')).toHaveText('Selected records');
  expect(await edition.locator('option').evaluateAll(xs=>xs.map(x=>x.value))).toEqual(['live','planning','sales','permits','faa','skyline','money','early']);
  for(const [id,count] of Object.entries({planning:8,sales:101,permits:296,faa:104,skyline:108,money:2,early:1})) {
    await edition.selectOption(id);
    await expect(page.locator('#fs-scope strong')).toContainText('Dated ');
    await expect(page.locator('#fs-scope strong')).toContainText(String(count));
    await expect(page.locator('#fs-scope .fs-range')).toContainText('2026');
    await expect(page.frameLocator('#fs-record-map').locator('.fs-edition-point')).toHaveCount(count);
    await expect(page.locator('[data-mode=all]')).toBeHidden();
    await expect(page.locator('.fs-coverage')).toBeHidden();
  }
  await page.waitForTimeout(650);
  expect(tries).toBe(2);
});

test('Live layer counts, date range and related FAA cases are accessible by keyboard',async({page})=>{
  await mockMapSources(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto(readerHome);
  await page.locator('.fs-map-jump, [data-edition] .bottom-nav a[href="/map/"]').click();
  const edition=page.locator('#fs-edition');
  await expect(edition).toBeVisible({timeout:15000});
  await page.locator('.fs-coverage summary').press('Enter');
  await expect(page.locator('#fs-coverage-body')).toContainText('Fort Lauderdale permits · 1');
  await edition.selectOption('faa');
  const panel=page.locator('#fs-findings');
  await page.locator('#fs-list').press('Enter');
  const more=panel.getByRole('button',{name:'More records'});
  while(await more.isVisible()) await more.press('Enter');
  await expect(panel.locator('li')).toHaveCount(104);
  await expect(panel).not.toContainText('Aventura');
  await expect(panel).toContainText('Pompano Beach');
  await panel.locator('li button').filter({hasText:/Terrasse · Building/}).press('Enter');
  await expect(panel).toContainText('Beach Causeway, LLC');
  await expect(panel).toContainText('Filed location');
  await panel.getByRole('button',{name:/View crane tower/}).press('Enter');
  await expect(panel.locator('code')).toHaveText('2026-ASO-19827-OE');
  await page.keyboard.press('Escape');
  await expect(edition).toBeFocused();
  await edition.selectOption('live');
  await expect(page.locator('[data-mode=all]')).toBeVisible();
  await expect(page.locator('.fs-coverage')).toBeVisible();
});

test("phone maps refit the dated sites when the live controls collapse", async ({page})=>{
  await mockMapSources(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto(readerHome);
  await page.locator('.fs-map-jump, [data-edition] .bottom-nav a[href="/map/"]').click();
  const chooser=page.locator('#fs-edition');
  await expect(chooser).toBeVisible({timeout:15000});
  const map=page.frameLocator('#fs-record-map').locator('#full-map');
  for (const id of ['skyline','faa']) {
    await chooser.selectOption(id);
    await expect(map.locator('.fs-edition-point')).toHaveCount(id==='skyline'?108:104);
    await expect.poll(()=>map.evaluate(async box=>{
      for(let i=0;i<4;i++) await new Promise(resolve=>requestAnimationFrame(resolve));
      const view=box.getBoundingClientRect();
      const points=Array.from(box.querySelectorAll('.fs-edition-point'),point=>{
        const r=point.getBoundingClientRect();
        return r.top+r.height/2-view.top;
      });
      const top=Math.min(...points),bottom=view.height-Math.max(...points);
      return view.height>300 && top>10 && bottom>10 && Math.abs(top-bottom)<12;
    })).toBe(true);
    await chooser.selectOption('live');
    await expect(map.locator('.fs-edition-point')).toHaveCount(0);
    await expect(page.locator('.fs-modes [data-mode=all]')).toBeVisible();
  }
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
      if (new URL(route.request().url()).searchParams.get('limit') !== '600' ||
          ++requests !== (first ? 1 : 2)) return route.fallback();
      pending = true;
      await gate;
      await route.fulfill(first ? {json:[]} : {status:500,json:{code:'unavailable'}});
    });
    const frame = page.frameLocator('#fs-record-map');
    const map = frame.locator('#full-map');
    const marker = map.locator('.fs-record-marker').first();
    const card = map.locator('.leaflet-popup-content');
    const selected = map.locator('.fs-active-pin');
    let point;
    try {
      await page.goto(readerHome);
      await page.locator('.fs-map-open, .ed-pages a[href="#broward-map"]').click();
      if (!first) {
        await expect.poll(() => requests).toBe(1);
        await expect(frame.locator('[data-signal-controls]')).not.toHaveAttribute('data-loading','1');
        const zoom = page.locator('.ed-map-tools button[aria-label="Zoom in"]');
        if (await zoom.count()) await zoom.click();
        else await map.locator('.leaflet-control-zoom-in').click();
      }
      await expect.poll(() => pending).toBe(true);
      await expect(marker).toBeVisible();
      point = await pinPosition(marker);
      await marker.click();
      await expect(card).toContainText('MAP-TEST-1');
      await card.evaluate(el => el.dataset.opened = 'original');
    } finally { release(); }
    await expect(map.locator('.fs-record-marker')).toHaveCount(0);
    const lines=page.locator('[data-frame-lines]');
    if (await lines.count()) {
      const name=card.locator('.fs-area-name');
      await expect(name).toHaveText('Flagler Village · Fort Lauderdale');
      await lines.uncheck();
      await expect(name).toHaveCount(0);
      await lines.check();
      await expect(name).toBeVisible();
    }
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
    await page.goto(readerHome);
    await page.locator('.fs-map-jump, [data-edition] .bottom-nav a[href="/map/"]').click();
    const frame = page.frameLocator('#fs-record-map');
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
  const frame=page.frameLocator('#fs-record-map'),map=frame.locator('#full-map');
  const marker=map.locator('.fs-record-marker'),card=map.locator('.leaflet-popup-content');
  try {
    await page.goto(readerHome);
    await page.locator('.fs-map-jump, [data-edition] .bottom-nav a[href="/map/"]').click();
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
