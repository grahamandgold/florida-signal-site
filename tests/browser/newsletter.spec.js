const {test,expect}=require('./fixtures');
async function openSignup(page){await page.getByRole('button',{name:'Get The Broward Lede — Free',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();}
async function fillSignup(page){await openSignup(page);await page.getByLabel('Email address',{exact:true}).fill('reader@example.com');await page.getByRole('button',{name:'Continue →',exact:true}).click();await page.getByLabel('ZIP code',{exact:true}).fill('33301');}
const synced={ok:true,existing:false,delivery:'synced',mailchimp_synced:true};
test.describe('Florida Signal public launch',()=>{
  test('keeps the original compact logo readable and prevents overflow at 320px',async({page})=>{
    await page.setViewportSize({width:320,height:844});await page.goto('/');
    await expect(page.locator('.brand img')).toBeVisible();await expect(page.locator('.brand img')).toHaveAttribute('src',/fs-lockup-compact-transparent-2510.png$/);
    await page.evaluate(()=>document.fonts.ready);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await openSignup(page);await expect(page.getByLabel('Email address',{exact:true})).toBeVisible();
    await page.getByLabel('Email address',{exact:true}).fill('reader@example.com');await page.getByRole('button',{name:'Continue →',exact:true}).click();await expect(page.getByLabel('ZIP code',{exact:true})).toBeVisible();
  });
  test('keeps the newsletter action in the first phone viewport',async({page})=>{
    await page.setViewportSize({width:390,height:844});await page.goto('/');const b=page.getByRole('button',{name:'Get The Broward Lede — Free',exact:true});await expect(b).toBeVisible();const r=await b.boundingBox();expect(r.y+r.height).toBeLessThan(844);await expect(page.getByRole('heading',{level:1})).toHaveText('Know what’s next.');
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
    await page.goto('/');await page.keyboard.press('Tab');await expect(page.getByRole('link',{name:'Skip to content'})).toBeFocused();await openSignup(page);await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();await expect(page.getByRole('button',{name:'Get The Broward Lede — Free',exact:true})).toBeFocused();
  });
  test('keeps canonical metadata, contacts and sample requests usable',async({page})=>{
    await page.goto('/');await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href','https://thefloridasignal.com/');await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content',/^https:\/\/thefloridasignal.com\/assets\/site-20261129\/share\//);await expect(page.locator('footer')).toContainText('desk@thefloridasignal.com');await expect(page.locator('footer')).not.toContainText('Audit');await expect(page.locator('footer')).not.toContainText('Social templates');await page.goto('/newsletters/condo-watch/');await expect(page.getByRole('link',{name:'Request a sample →',exact:true})).toHaveAttribute('href',/^mailto:desk@thefloridasignal.com/);await expect(page.getByText('Paid subscriptions and automated alerts have not launched.',{exact:false})).toBeVisible();
  });
  test('keeps the former newsletter URL as an alias for the front door',async({page})=>{
    await page.goto('/newsletter/');expect(new URL(page.url()).pathname).toBe('/');await expect(page.getByRole('heading',{level:1})).toHaveText('Know what’s next.');
  });
  test('preserves subscriber privacy information with the readable brand',async({page})=>{
    await page.goto('/privacy/');await expect(page.getByRole('heading',{level:1})).toHaveText('Privacy, in plain English.');await expect(page.getByText('We do not sell your personal information.')).toBeVisible();await expect(page.getByRole('heading',{name:'Privacy-minimized analytics'})).toBeVisible();await expect(page.locator('.brand img')).toHaveAttribute('src',/compact-transparent-2510.png$/);
  });
});
