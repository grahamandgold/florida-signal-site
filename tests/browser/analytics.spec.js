const {test,expect}=require('./fixtures');

test('keeps Google and first-party analytics off before a choice and after Only essential',async({page})=>{
  const events=[];page.on('request',r=>{if(r.url().includes('/api/events'))events.push(r);});
  await page.goto('/');
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeVisible();
  await expect(page.locator('#fs-analytics-scope, #fs-google-analytics')).toHaveCount(0);
  expect(events).toHaveLength(0);
  await page.getByRole('button',{name:'Only essential',exact:true}).click();
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await page.goto('/research/');
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await expect(page.locator('#fs-analytics-scope, #fs-google-analytics')).toHaveCount(0);
  expect(events).toHaveLength(0);
});

test('allows a reader to change and withdraw analytics consent across pages',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  if(new URL(page.url()).hostname==='thefloridasignal.com')await expect(page.frameLocator('#fs-analytics-scope').locator('#fs-google-analytics')).toHaveAttribute('src','https://www.googletagmanager.com/gtag/js?id=G-RZD8DE7F8R');
  else await expect(page.locator('#fs-analytics-scope, #fs-google-analytics')).toHaveCount(0);
  await page.goto('/about/');
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await expect(page.getByRole('button',{name:'Allow analytics',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'Only essential',exact:true}).click();
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await expect(page.locator('#fs-analytics-scope, #fs-google-analytics')).toHaveCount(0);
});

test('keeps the consent choice usable at 320px and discloses Google Analytics',async({page})=>{
  await page.setViewportSize({width:320,height:844});await page.goto('/privacy/');
  const panel=page.getByRole('region',{name:'Website analytics',exact:true});
  await expect(panel).toBeHidden();
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await expect(panel).toBeVisible();
  const metrics=await panel.evaluate(e=>({width:e.getBoundingClientRect().width,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,viewport:innerWidth}));
  expect(metrics.left).toBeGreaterThanOrEqual(0);expect(metrics.right).toBeLessThanOrEqual(metrics.viewport);
  await expect(page.getByRole('button',{name:'Allow analytics',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Only essential',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Google privacy information',exact:true})).toHaveAttribute('href','https://policies.google.com/privacy');
});

// localhost disables GA intentionally. Give the local files the public origin
// in this isolated page, intercepting every request before any network IO.
test.describe('GA4 signup checks without any live traffic', () => {
  test.use({ serviceWorkers: 'block' });
  for (const width of [390, 1440]) {
    test('queues one consented view and one saved signup at ' + width + 'px', async ({page}) => {
      const path = require('node:path');
      const fs = require('node:fs');
      const root = path.resolve(__dirname, '../..');
      const origin = 'https://thefloridasignal.com';
      const measurementId = 'G-RZD8DE7F8R';
      const tags = [], telemetry = [], signupRequests = [];
      const button = name => page.getByRole('button', { name, exact: true });
      await page.setViewportSize({width, height: 900});
      await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.hostname === 'www.googletagmanager.com') {
          tags.push(url.searchParams.get('id'));
          return route.fulfill({ contentType: 'application/javascript', body: 'document.body.textContent=JSON.stringify([location.search, location.hash, document.referrer, document.links.length, document.forms.length, window.dataLayer.filter(x=>x[1]==="page_view").length])' });
        }
        if (url.pathname.startsWith('/api/')) {
          const headers = {'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type'};
          if (request.method() === 'OPTIONS') return route.fulfill({status: 204, headers});
          if (url.pathname === '/api/events') telemetry.push(request.postDataJSON());
          if (url.pathname === '/api/subscribe') {
            signupRequests.push(request.method());
            return route.fulfill({headers, json: {ok:true, existing:false, delivery:'synced', mailchimp_synced:true}});
          }
          return route.fulfill({headers, json: {ok:true, stories:[], meetings:[], records:[], items:[]}});
        }
        if (url.origin === origin && request.method() === 'GET' && /(?:\/$|\.(?:css|js|woff2|html)$)/.test(url.pathname)) {
          const file = path.resolve(root, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
          if (file.startsWith(root + path.sep) && fs.existsSync(file)) return route.fulfill({path: file});
        }
        return route.abort();
      });
      await page.goto(origin + '/?utm_source=test&q=secret_term&email=private%40example.test#secret_id');
      expect(tags).toEqual([]);
      expect(telemetry).toEqual([]);
      await button('Analytics choices').click();
      await button('Allow analytics').click();
      await page.locator('body[data-edition] #newsletters, body:not([data-edition]) .fs-lead').getByRole('button',{name:'Get The Broward Lede, free.',exact:true}).click();
      await page.getByLabel('Email address',{exact:true}).fill('private@example.test');
      await button('Continue →').click();
      await page.getByLabel('ZIP code',{exact:true}).fill('33301');
      await button('Join The Broward Lede →').click();
      await page.waitForFunction(() => window.dataLayer?.some(event => event[1] === 'newsletter_signup_saved'));
      const commands = await page.evaluate(() => window.dataLayer.map(row => Array.from(row)));
      await expect(page.frameLocator('#fs-analytics-scope').locator('body')).toHaveText('["","","",0,0,1]');
      await expect(page.locator('#fs-google-analytics')).toHaveCount(0);
      expect(tags).toEqual([measurementId]);
      expect(signupRequests).toEqual(['POST']);
      expect(commands.find(([kind]) => kind === 'config')).toEqual(['config',measurementId,expect.objectContaining({send_page_view:false})]);
      for (const name of ['page_view','newsletter_signup_saved']) {
        const rows = commands.filter(([kind,event]) => kind === 'event' && event === name);
        expect(rows).toHaveLength(1);
        expect(rows[0][2]).toMatchObject({send_to:measurementId,page_location:origin+'/?utm_source=test'});
      }
      expect(JSON.stringify([commands,telemetry])).not.toMatch(/secret_term|secret_id|private@|33301|example\.test|private%40/i);
      await page.keyboard.press('Escape');
      await button('Analytics choices').click();
      await button('Only essential').click();
      await page.waitForFunction(() => !window.dataLayer);
      await page.goto(origin + '/newsletters/');
      expect(tags).toEqual([measurementId]);
    });
  }
});

test('tracks consented reader choices without links, addresses or payment claims',async({page})=>{
  const origin='https://thefloridasignal.com';
  const file=require('node:path').resolve(__dirname,'../../assets/site-20261129/analytics.js');
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/analytics.js')return route.fulfill({path:file});
    return route.fulfill({contentType:'text/html',body:`<footer></footer>
      <a id="trial" href="https://buy.stripe.com/test-private"><b>Start trial</b></a>
      <a id="manage" href="https://billing.stripe.com/p/login/private">Manage</a>
      <div id="broward-map"><button data-mode="all">Permit heat</button></div>
      <select id="ra-view"><option>all</option><option>developers</option><option>secret</option></select>
      <input id="ra-lines" type="checkbox"><script src="/analytics.js"></script>
      <script>document.onclick=e=>{if(e.target.closest('a'))e.preventDefault()}</script>`});
  });
  await page.goto(origin+'/research/?address=secret');
  const click=async()=>{
    await page.click('#trial b'); await page.click('#manage');await page.click('[data-mode=all]');
    await page.selectOption('#ra-view','developers');await page.selectOption('#ra-view','secret');await page.click('#ra-lines');
  };
  await click();
  expect(await page.evaluate(()=>window.dataLayer)).toBeUndefined();
  await page.click('.fs-analytics-settings');await page.click('.fs-consent-allow');
  await click();
  const events=await page.evaluate(()=>window.dataLayer.filter(row=>row[0]==='event').map(row=>Array.from(row)));
  expect(events.map(row=>row[1])).toEqual(['page_view','trial_link_click','manage_subscription_click','permit_heat_click','research_view','neighborhood_lines']);
  expect(events[4][2].view_name).toBe('developers');
  expect(events[5][2].layer_state).toBe('off');
  expect(JSON.stringify(events)).not.toMatch(/secret|private|stripe|purchase|payment/);
});
