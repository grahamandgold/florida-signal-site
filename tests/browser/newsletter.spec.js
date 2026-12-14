const {test,expect}=require('./fixtures');
const headline = 'Follow early development plans in Fort Lauderdale.';
function heroSignup(page) {
  return page.locator('body[data-edition] #newsletters, body:not([data-edition]) .fs-lead').getByRole('button', {name:'Get The Broward Lede, free.', exact:true});
}
async function openSignup(page){await heroSignup(page).click();await expect(page.getByRole('dialog')).toBeVisible();}
async function fillSignup(page){await openSignup(page);await page.getByLabel('Email address',{exact:true}).fill('reader@example.com');await page.getByRole('button',{name:'Continue →',exact:true}).click();await page.getByLabel('ZIP code',{exact:true}).fill('33301');}
const synced={ok:true,existing:false,delivery:'synced',mailchimp_synced:true};
test.describe('Florida Signal public launch',()=>{
  test('keeps the compact logo readable and prevents overflow at 320px',async({page})=>{
    await page.setViewportSize({width:320,height:844});await page.goto('/');
    if(await page.locator('.ed-head').count()) {
      await expect(page.locator('.ed-head .ed-symbol')).toBeVisible();
      await expect(page.locator('.ed-head .ed-sig')).toHaveText('Development Intelligence');
    } else {
      await expect(page.locator('.brand img')).toBeVisible();
      await expect(page.locator('.brand img')).toHaveAttribute('src',/fs-lockup-compact-transparent-2510.png$/);
    }
    await page.evaluate(()=>document.fonts.ready);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await openSignup(page);await expect(page.getByLabel('Email address',{exact:true})).toBeVisible();
    await page.getByLabel('Email address',{exact:true}).fill('reader@example.com');await page.getByRole('button',{name:'Continue →',exact:true}).click();await expect(page.getByLabel('ZIP code',{exact:true})).toBeVisible();
  });
  test('puts the offer on the first phone screen under the lead',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto('/');
    await page.evaluate(()=>document.fonts.ready);
    const signed = await page.locator('.ed-lead').count();
    const cta = signed ? page.locator('.ed-lead + .ed-offer .fs-primary') : heroSignup(page);
    await expect(cta).toBeInViewport({ratio:1});
    await expect(page.locator('.fs-title')).toHaveText(headline);
    if (signed) {
      await expect(cta).toHaveText('Start two free weeks');
      expect((await cta.boundingBox()).y + (await cta.boundingBox()).height).toBeLessThan((await page.locator('.bottom-nav').boundingBox()).y);
    }
  });
  test('keeps the illustrated subscription options and research tools legible on a phone',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto('/');
    const section=page.locator('#newsletters');
    await expect(section.locator('h3')).toHaveText(['Pre-Application Watch','The Broward Lede','Condo Watch']);
    await expect(section.locator('.fs-rate')).toHaveText(['$499 a month','Free']);
    await expect(section.locator('.fs-terms')).toContainText('14 days free, then monthly billing.');
    await expect(section.locator('img')).toHaveCount(3);
    for(const image of await section.locator('img').all()){
      await image.scrollIntoViewIfNeeded();
      if(await image.evaluate(el=>el.closest('.fs-paid')!==null)){
        await expect(image).toHaveAttribute('alt',/planning requests/);
        await expect(image).toHaveAttribute('src',/planning-requests-2026-12-11\.jpg$/);
      } else await expect(image).toHaveAttribute('alt','');
      await expect.poll(()=>image.evaluate(el=>el.complete&&el.naturalWidth>0&&el.width>0&&el.height>0)).toBe(true);
    }
    await expect(section.getByRole('link',{name:'Condo Watch'})).toHaveAttribute('href','/newsletters/condo-watch/');
    await expect(section).toContainText('$399 per company per month');
    await expect(section).not.toContainText('Development Watch');
    await expect(section.getByRole('link',{name:'View all newsletters'})).toHaveAttribute('href','/newsletters/');
    await expect(page.getByLabel('Search a Fort Lauderdale address')).toHaveAttribute('placeholder','Enter an address.');
    const links=page.locator('.research-entry-links a');
    const research=await links.nth(1).boundingBox(),search=await links.nth(2).boundingBox();
    expect(research.y).toBe(search.y);
    expect(search.height).toBeGreaterThanOrEqual(44);
    await page.setViewportSize({width:1440,height:960});
    const buttons=section.locator('.fs-cta');
    const tops=await buttons.evaluateAll(items=>items.map(b=>Math.round(b.getBoundingClientRect().top)));
    expect(tops[0]).toBe(tops[1]);
    const paid=await section.locator('.fs-paid').boundingBox();
    const free=await section.locator('.fs-lede').boundingBox();
    expect(paid.width/(paid.width+free.width)).toBeCloseTo(.6,1);
  });
  test('keeps the lead story usable with an approved photo, a failed photo or no photo',async({page})=>{
    test.skip(Boolean(process.env.SITE_BASE_URL), 'Uses the local photo fixture and an intercepted image failure');
    await page.goto('/');
    const section=page.locator('#latest-intelligence');
    const lead=section.locator('.home-news-feature');
    const photo=lead.locator('img');
    const headline=lead.locator('h3 a');
    const url=await headline.getAttribute('href');
    await photo.scrollIntoViewIfNeeded();
    await photo.evaluate(img=>img.decode());
    await page.evaluate(()=>document.fonts.ready);
    await expect(lead.locator('figcaption')).toBeVisible();
    await expect(lead.locator('a').first()).toHaveAttribute('href',url);
    await expect(section.locator('.home-news-row[data-topic]')).toHaveCount(3);
    await expect(section.locator('.fs-illustration-credit')).toHaveText(Array(3).fill('AI illustration'));
    const illustration=where=>where.evaluate(el=>getComputedStyle(el,'::before').content);
    const position=()=>headline.evaluate(el=>el.getBoundingClientRect().top-el.closest('article').getBoundingClientRect().top);
    const before=await position();
    await page.route('**/missing-lead.jpg',r=>r.abort());
    const src=await photo.getAttribute('src');
    await photo.evaluate(el=>el.src='/missing-lead.jpg');
    await expect(lead).toHaveClass(/fs-missing-art/);
    expect(await illustration(lead.locator('a').first())).toBe('"AI illustration · Florida Signal"');
    await expect(lead.locator('figcaption')).toBeHidden();
    await expect(lead.getByRole('link')).toHaveCount(1);
    expect(await position()).toBeCloseTo(before,0);
    await photo.evaluate(async(el,src)=>{el.src=src;await el.decode()},src);
    await expect(lead).not.toHaveClass(/fs-missing-art/);
    await expect(lead.locator('figcaption')).toBeVisible();
    await lead.locator('a').first().evaluate(el=>el.remove());
    for (const width of [390,1440]){
      await page.setViewportSize({width,height:900});
      expect(await illustration(lead)).toBe('"AI illustration · Florida Signal"');
      await expect(headline).toHaveAttribute('href',url);
      await expect(headline).toBeVisible();
      expect(await section.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    }
  });
  test('loads the three local typefaces and uses the editorial styles at both widths',async({page})=>{
    const remote=[];
    page.on('request',request=>{
      if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(request.url())) remote.push(request.url());
    });
    await page.goto('/');
    for(const width of [390,1440]) {
      await page.setViewportSize({width,height:900});
      const result=await page.evaluate(async()=>{
        await document.fonts.ready;
        const checks=[
          ['.fs-title span','Newsreader','normal'],
          ['.fs-title em','Newsreader','italic'],
          ['.fs-kicker','Archivo','normal'],
          ['.fs-dates time','Archivo','normal'],
          ['#fs-address','Archivo','normal'],
          ['.fs-source','IBM Plex Mono','normal']
        ];
        return checks.map(([selector,name,style])=>{
          const el=document.querySelector(selector), css=getComputedStyle(el);
          const spec=style+' '+css.fontWeight+' '+css.fontSize+' "'+name+'"';
          const face=[...document.fonts].some(f=>f.family.replace(/["']/g,'')===name && f.style===style && f.status==='loaded');
          return {selector,ok:face && document.fonts.check(spec,el.textContent.trim()) &&
            css.fontFamily.split(',')[0].replace(/["']/g,'')===name && css.fontStyle===style &&
            (name!=='Archivo'||css.fontWeight==='600')};
        });
      });
      expect(result.filter(check=>!check.ok)).toEqual([]);
      expect(await page.locator('.fs-fine, .fs-section-head p, .fs-kicker, .fs-case-id, .fs-map-note, figcaption, time').evaluateAll(els=>
        els.filter(el=>el.getClientRects().length && parseFloat(getComputedStyle(el).fontSize)<13).map(el=>el.outerHTML.slice(0,80)))).toEqual([]);
    }
    await expect(page.locator('link[rel="preload"][as="font"][href$=".woff2"]')).toHaveCount(2);
    expect(remote).toEqual([]);
  });
  test('keeps reporting at the top at phone and desktop widths',async({page})=>{
    await page.goto('/');
    if (await page.locator('.ed-lead').count()) {
      for(const width of [320,390,960,1440]){
        await page.setViewportSize({width,height:844});
        await expect(page.locator('.ed-lead .ed-visual')).toBeInViewport();
        await expect(page.locator('.ed-lead h1')).toBeVisible();
        await expect(page.locator('#latest-intelligence + .ed-tasks + #ed-records')).toHaveCount(1);
        await expect(page.locator('.ed-tasks a')).toHaveText(['Check an address','What’s nearby?','Compare neighborhoods','Upcoming decisions']);
        await expect(page.locator('.ed-tasks a[href="/nearby/"]')).toBeVisible();
        await expect(page.locator('.ed-lead + .ed-offer .fs-title')).toHaveText(headline);
      }
      return;
    }
    const news=page.locator('.fs-lead + #latest-intelligence');
    await expect(news.locator('[data-approved-home-news] h3 a').first()).toBeVisible();
    await expect(page.locator('#latest-intelligence ~ .fs-band')).toHaveCount(1);
    for(const width of [320,390,960,1440]){
      await page.setViewportSize({width,height:844});
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      const jump=page.getByRole('link',{name:'Latest stories',exact:true});
      await expect(jump).toBeInViewport();
      expect(await jump.evaluate(el=>el.previousElementSibling.getBoundingClientRect().right<=el.getBoundingClientRect().left)).toBe(true);
      await jump.click();
      await expect(news.locator('h2')).toBeInViewport();
      await expect(news).toBeFocused();
    }
  });
  test('places a dated multi-source preview after reporting and links to public research',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto('/');
    if(await page.locator('#ed-records').count()){
      await expect(page.locator('#ed-menu a[href="/research/"]')).toHaveText('Research');
      const samples=page.locator('#ed-records .fs-coverage #ed-scroll');
      await expect(samples).toBeHidden();
      await page.locator('.fs-coverage summary').click();
      await expect(samples).toBeVisible();
      await expect(samples.locator('strong')).toHaveText(['296 permit filings','101 deeds','8 mapped requests','104 FAA filings']);
      await expect(samples.locator('[data-sample=planning]')).toContainText('Nov. 11–Dec. 10');
      await samples.locator('[data-sample=planning]').click();
      await expect(page.locator('#fs-edition')).toHaveValue('planning');
      return;
    }
    const panel=page.locator('#latest-intelligence + script + .fs-map-preview');
    await expect(panel).toHaveCount(1);
    await expect(panel.locator('iframe')).toHaveCount(0);
    await expect(page.locator('.fs-map-preview + .fs-band')).toHaveCount(1);
    await expect(page.locator('#fs-record-map')).toHaveAttribute('loading','lazy');
    await expect(panel).toContainText('Broward on the map');
    await expect(panel.locator('dt')).toHaveText(['Planning requests','Sales & mortgages','Building permits','FAA filings']);
    await expect(panel.locator('dd strong')).toHaveText(['8 of 15 mapped','101 deeds','296 filings','104 cases']);
    await expect(panel).toContainText('Seven requests await location checks');
    await expect(panel).toContainText('Nov. 11–Dec. 10');
    await expect(panel.locator('img')).toHaveAttribute('src',/planning-requests/);
    await expect(panel.getByRole('link',{name:/Open the live map/})).toHaveAttribute('href','#broward-map');
    await expect(panel.getByRole('link',{name:/OpenStreetMap/})).toHaveAttribute('href','https://www.openstreetmap.org/copyright');
    await expect(page.locator('.fs-map-note')).toContainText('Sample of 36 requests at 35 sites');
    await expect(page.locator('.fs-jump').getByRole('link',{name:'Data Room'})).toHaveAttribute('href','/fort-lauderdale/graphics/');
    await panel.scrollIntoViewIfNeeded();
    await expect.poll(()=>panel.locator('img').evaluate(image=>image.naturalWidth)).toBeGreaterThan(0);
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      expect(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth && document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
  });
  test('mobile shortcuts focus the same expanded map with keyboard and back navigation',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto('/');
    const map=page.locator('#broward-map'), expand=page.locator('#fs-expand-map');
    const bottom=page.locator('.bottom-nav a[href="/map/"]');
    const signed=await page.locator('.ed-open').count();
    const links = signed ? [bottom, page.locator('#ed-menu a[href="#broward-map"]')] :
      [page.locator('.fs-map-jump'),page.locator('.fs-map-open'),bottom];
    await expect(links[0]).toBeInViewport();
    for(const link of links){
      if(signed && link!==bottom) await page.locator('.ed-open').click();
      await link.focus();
      await link.press('Enter');
      await expect(page).toHaveURL(/#broward-map$/);
      await expect(map).toBeFocused();
      await expect(expand).toHaveAttribute('aria-expanded','true');
      if(signed) {
        await expect(expand).toBeInViewport();
        await expect(map.getByRole('heading',{name:'Records map'})).toBeAttached();
      } else await expect(page.locator('#home-map-title')).toBeInViewport();
      await expect(map.locator('iframe')).toHaveCount(1);
      await expand.press('Escape');
      await expect(expand).toHaveAttribute('aria-expanded','false');
      await page.goBack();
      await expect(page).not.toHaveURL(/#broward-map$/);
    }
  });
  test('shows the Holy Cross intervals, a mapped sample filing and the audience photo',async({page})=>{
    await page.goto('/');
    await expect(page.locator('.fs-days li')).toHaveText(['83 days to the site plan','352 more days to the permit application']);
    await expect(page.locator('.fs-how ol li')).toHaveCount(3);
    await expect(page.locator('.fs-form b')).toHaveText('UDP-PDMR-26181');
    await expect(page.locator('.fs-form mark')).toHaveText('345');
    await expect(page.getByRole('link',{name:/See the full example/})).toHaveAttribute('href','#inside-a-filing');
    await expect(page.locator('.fs-readers dt')).toHaveCount(4);
    for (const width of [320,390,850,1100,1440]){
      await page.setViewportSize({width,height:920});
      await page.evaluate(()=>document.fonts.ready);
      const intact=await page.locator('.fs-form-line:last-child,.fs-letter b').evaluateAll(items=>items.every(el=>
        el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().bottom<el.closest('.fs-print').getBoundingClientRect().bottom
      ));
      expect(intact).toBe(true);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
    for(const image of await page.locator('.fs-locator img, .fs-who img').all()){
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(el=>el.decode());
      await expect(image).toHaveAttribute('alt',/.+/);
    }
  });
  test('shows the selected dark homepage, dated review and city contract value',async({page})=>{
    await page.goto('/');
    await expect(page.locator('body')).toHaveAttribute('data-design','dark');
    await expect(page.locator('.fs-title')).toHaveText(headline);
    const band=page.locator('.fs-band');
    await expect(band).toContainText('January 2025 – June 2026');
    await expect(band.locator('time[datetime="2026-12-13"]')).toHaveText('As of Dec. 13, 2026');
    await expect(band.locator('dt')).toHaveText(['14 months','294','60%',/About\s+7 months/]);
    await expect(band.locator('dd')).toHaveText([
      'Holy Cross emergency department, request to permit application',
      'planning requests reviewed','followed by a permit filing on the same property',
      'median gap to a major permit filing on the same property'
    ]);
    const methodology = band.locator('summary');
    await expect(methodology).toHaveText('How we matched the records');
    await methodology.focus();
    await page.keyboard.press('Enter');
    await expect(band.getByText(/two filings can involve different projects/)).toBeVisible();
    await expect(band.getByText(/median gap was 210 days/)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(band.getByRole('link',{name:'Holy Cross emergency department'})).toHaveAttribute('href','#seen-early');
    const example=page.locator('#seen-early');
    await expect(example.locator('.fs-source')).toHaveCount(3);
    await expect(example).toContainText('$11.8 million contract value');
    expect((await example.innerText()).match(/\$[\d.,]+/g)).toEqual(['$11.8']);
    const offers=page.getByRole('link',{name:'Start two free weeks',exact:true});
    await expect(offers).toHaveCount(2);
    for(const link of await offers.all()) await expect(link).toHaveAttribute('href','https://buy.stripe.com/9B614n3vI2BG8YX7V8asg02');
    await expect(page.locator('.fs-paid .fs-terms')).toContainText('14 days free, then monthly billing.');
    await expect(band).toContainText('Florida Signal analysis of city and county records');
    const free=page.locator('.fs-products').getByRole('button',{name:'Get The Broward Lede, free.',exact:true});
    await free.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(free).toBeFocused();
  });
  test('submits only after email and ZIP with the existing city and topic contract',async({page})=>{
    let posted=null;await page.route('**/api/subscribe',async r=>{posted=r.request().postDataJSON();await r.fulfill({json:synced});});await page.goto('/');await openSignup(page);await page.getByLabel('Email address',{exact:true}).fill('reader@example.com');await page.getByRole('button',{name:'Continue →',exact:true}).click();expect(posted).toBeNull();await page.getByLabel('ZIP code',{exact:true}).fill('33301');await page.getByRole('button',{name:'Join The Broward Lede →',exact:true}).click();await expect(page.locator('#signup-status')).toContainText('Your signup is saved.');expect(posted).toMatchObject({email:'reader@example.com',zip:'33301',source:'florida-lede-public-20261129',cities:['fort-lauderdale']});expect(posted.interests).toHaveLength(6);await expect(page.getByRole('button',{name:'Signup saved ✓'})).toBeDisabled();
  });
  test('preserves valid campaign attribution without putting contacts in analytics',async({page})=>{
    let posted=null;await page.addInitScript(()=>{window.__events=[];document.addEventListener('fs-analytics',e=>window.__events.push(e.detail));});await page.route('**/api/subscribe',async r=>{posted=r.request().postDataJSON();await r.fulfill({json:synced});});await page.goto('/?utm_source=linkedin&utm_medium=profile&utm_campaign=founding');await page.getByRole('button',{name:'Analytics choices',exact:true}).click();await page.getByRole('button',{name:'Allow analytics',exact:true}).click();await fillSignup(page);await page.getByRole('button',{name:'Join The Broward Lede →',exact:true}).click();await expect(page.locator('#signup-status')).toContainText('Your signup is saved.');expect(posted).toMatchObject({utm_source:'linkedin',utm_medium:'profile',utm_campaign:'founding'});const events=await page.evaluate(()=>window.__events);expect(events.map(x=>x.event)).toEqual(expect.arrayContaining(['page_view','newsletter_submit','newsletter_signup_saved']));expect(JSON.stringify(events)).not.toContain('reader@example.com');expect(JSON.stringify(events)).not.toContain('33301');
  });
  for(const delivery of ['pending','local_only'])test(`explains ${delivery} capture without claiming delivered email`,async({page})=>{
    await page.route('**/api/subscribe',r=>r.fulfill({json:{ok:true,delivery,mailchimp_synced:false}}));await page.goto('/');await fillSignup(page);await page.getByRole('button',{name:'Join The Broward Lede →',exact:true}).click();await expect(page.locator('#signup-status')).toContainText('Email delivery is still being confirmed.');
  });
  test('retains the signup on service failure and allows a retry',async({page})=>{
    await page.route('**/api/subscribe',r=>r.fulfill({status:503,json:{ok:false}}));await page.goto('/');await fillSignup(page);await page.getByRole('button',{name:'Join The Broward Lede →',exact:true}).click();await expect(page.locator('#signup-status')).toContainText('temporarily unavailable');await expect(page.getByLabel('ZIP code',{exact:true})).toHaveValue('33301');await expect(page.getByRole('button',{name:'Try again →',exact:true})).toBeEnabled();
  });
  test('requires a supported topic and keeps the honeypot out of keyboard flow',async({page})=>{
    let submitted=false;await page.route('**/api/subscribe',r=>{submitted=true;return r.fulfill({json:synced});});await page.goto('/');await fillSignup(page);await page.getByText('Topics · choose at least one',{exact:true}).click();for(const b of await page.locator('input[name=topic]').all())await b.uncheck();await page.getByRole('button',{name:'Join The Broward Lede →',exact:true}).click();await expect(page.locator('#signup-status')).toContainText('Choose at least one topic');expect(submitted).toBe(false);await expect(page.locator('input[name=company_website]')).toHaveAttribute('tabindex','-1');
  });
  test('supports keyboard entry, Escape and focus return',async({page})=>{
    await page.goto('/');await page.keyboard.press('Tab');await expect(page.getByRole('link',{name:'Skip to content'})).toBeFocused();await openSignup(page);await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();await expect(heroSignup(page)).toBeFocused();
  });
  test('keeps canonical metadata and subscription contacts usable',async({page})=>{
    await page.goto('/');await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href','https://thefloridasignal.com/');await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content',/^https:\/\/thefloridasignal.com\/assets\/site-20261129\/share\//);await expect(page.locator('footer')).toContainText('desk@thefloridasignal.com');await expect(page.locator('footer')).not.toContainText('Audit');await expect(page.locator('footer')).not.toContainText('Social templates');await page.goto('/newsletters/condo-watch/');await expect(page.getByRole('link',{name:'Ask the desk a question →',exact:true})).toHaveAttribute('href',/^mailto:desk@thefloridasignal.com/);await expect(page.getByRole('link',{name:'Subscribe to Condo Watch →',exact:true})).toBeVisible();
  });
  test('keeps the former newsletter URL as an alias for the front door',async({page})=>{
    await page.goto('/newsletter/');expect(new URL(page.url()).pathname).toBe('/');await expect(page.locator('.fs-title')).toHaveText(headline);
  });
  test('preserves subscriber privacy information with the readable brand',async({page})=>{
    await page.goto('/privacy/');await expect(page.getByRole('heading',{level:1})).toHaveText('Privacy, in plain English.');await expect(page.getByText('We do not sell your personal information.')).toBeVisible();await expect(page.getByRole('heading',{name:'Privacy-minimized analytics'})).toBeVisible();await expect(page.locator('.ed-head .ed-symbol,.brand img')).toHaveAttribute('src',/compact-transparent-2510.png$|fs-emblem-reverse-color-256.png$/);
  });
});

test('Pre-Application Watch pages agree on scope, price, trial and delivery',async({page})=>{
  for(const [path,offer] of [['/','.fs-paid'],['/newsletters/','.preapp-watch']]){
    await page.goto(path);
    await expect(page.locator('body')).not.toContainText(/founding|rate locked|12.month lock/i);
    const panel=page.locator(offer);
    for (const term of ['Pre-Application Watch','Monday report','selected','development review','FAA height cases','demolition permits','ownership','recorded financing','checkout email','manually','$499 a month','14 days free, then monthly billing.']) {
      await expect(panel).toContainText(term);
    }
    await expect(panel).not.toContainText('$150 a month');
    if(path==='/' && await page.locator('.ed-offer').count()) {
      await expect(page.locator('.ed-offer')).toContainText('$499/month after trial');
    }
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      await page.evaluate(()=>document.fonts.ready);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
    await expect(panel.locator('a[href^="https://buy.stripe.com/"]')).toHaveAttribute('href','https://buy.stripe.com/9B614n3vI2BG8YX7V8asg02');
  }
});

test('Condo Watch has its own company checkout and retired offers point to current options',async({page})=>{
  await page.goto('/newsletters/development-watch/');
  await expect(page).toHaveURL(/\/newsletters\/$/);
  await expect(page.locator('main')).not.toContainText('Development Watch');
  await expect(page.locator('main')).toContainText('$399 per company per month');
  await page.getByRole('link',{name:'Explore Condo Watch'}).click();
  await expect(page.locator('main')).toContainText('$399 per company per month');
  await expect(page.locator('main')).toContainText('set up delivery manually');
  await expect(page.locator('main')).not.toContainText(/\$149|free trial|reserve.study/i);
  const link=page.getByRole('link',{name:'Subscribe to Condo Watch'});
  await expect(link).toHaveAttribute('href','https://buy.stripe.com/4gM28rc2e1xCcb96R4asg01');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    await page.evaluate(()=>document.fonts.ready);
    await expect(link).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('keeps the reader navigation on one line and secondary sections in the menu',async({page})=>{
  await page.goto('/');
  await page.evaluate(()=>document.fonts.ready);
  const head=page.locator('header.ed-head');
  for(const width of [320,375,390,768,979,980,1024,1100,1101,1131,1200,1280,1300,1440,1510,1920]){
    await page.setViewportSize({width,height:865});
    const broken=await head.evaluate(el=>{
      const parts=[...el.querySelectorAll('.ed-pages a,.ed-sub,.ed-open,.ed-brand,.ed-find')].filter(n=>n.getClientRects().length);
      return parts.filter((n,i)=>{
        const rect=n.getBoundingClientRect();
        return rect.left<0||rect.right>innerWidth+1||i>0&&rect.left+1<parts[i-1].getBoundingClientRect().right||
          (n.matches('.ed-pages a,.ed-sub')&&n.getClientRects().length&&Array.from(n.childNodes).some(c=>{
            if(c.nodeType!==3||!c.textContent.trim())return false;
            const range=document.createRange();range.selectNodeContents(c);return range.getClientRects().length>1;
          }));
      }).map(n=>n.className+' '+n.innerText);
    });
    expect(broken,'navigation at '+width).toEqual([]);
    if(width>=980)await expect(head.locator('.ed-pages a')).toHaveText(['News','Records map','Nearby','Meetings','Newsletters']);
  }
  await head.locator('.ed-open').click();
  await expect(page.locator('#ed-menu a[href="/research/"]')).toBeVisible();
  await expect(page.locator('#ed-menu a[href="/about/"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(head.locator('.ed-open')).toBeFocused();
});
