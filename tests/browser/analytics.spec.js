const {test,expect}=require('./fixtures');

test('keeps Google and first-party analytics off before a choice and after Only essential',async({page})=>{
  const events=[];page.on('request',r=>{if(r.url().includes('/api/events'))events.push(r);});
  await page.goto('/');
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeVisible();
  await expect(page.locator('#fs-google-analytics')).toHaveCount(0);
  expect(events).toHaveLength(0);
  await page.getByRole('button',{name:'Only essential',exact:true}).click();
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await page.goto('/research/');
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await expect(page.locator('#fs-google-analytics')).toHaveCount(0);
  expect(events).toHaveLength(0);
});

test('allows a reader to change and withdraw analytics consent across pages',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  if(new URL(page.url()).hostname==='thefloridasignal.com')await expect(page.locator('#fs-google-analytics')).toHaveAttribute('src','https://www.googletagmanager.com/gtag/js?id=G-RZD8DE7F8R');
  else await expect(page.locator('#fs-google-analytics')).toHaveCount(0);
  await page.goto('/about/');
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await expect(page.getByRole('button',{name:'Allow analytics',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'Only essential',exact:true}).click();
  await expect(page.getByRole('region',{name:'Website analytics',exact:true})).toBeHidden();
  await expect(page.locator('#fs-google-analytics')).toHaveCount(0);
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
