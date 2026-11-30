const {test,expect}=require('@playwright/test');
test('map searches open the full map where record results remain visible',async({page})=>{
  await page.goto('/map/');
  await page.getByRole('searchbox',{name:'Search the public field map',exact:true}).fill('San Marco');
  await page.getByRole('button',{name:'Search full field map',exact:true}).click();
  await expect(page).toHaveURL(/\/fort-lauderdale\/neighborhoods\/\?q=/);
  expect(new URL(page.url()).searchParams.get('q')).toBe('San Marco');
  await expect(page.getByRole('region',{name:'Development record search',exact:true})).toBeVisible();
  expect(new URL(page.url()).searchParams.has('embed')).toBe(false);
});
test('news excludes draft material even if an upstream payload accidentally includes it',async({page})=>{
  await page.route('**/api/cms',r=>r.fulfill({json:{configured:true,connected:true,stories:[
    {id:'public',title:'Approved public brief',summary:'Source-linked public text',review_status:'approved',source_links:['https://example.com/record']},
    {id:'private',title:'Internal draft that must stay private',review_status:'draft',source_links:['https://example.com/record']}
  ]}}));
  await page.goto('/news/');
  await expect(page.getByRole('heading',{name:'Approved public brief',exact:true})).toBeVisible();
  await expect(page.getByText('Internal draft that must stay private',{exact:true})).toHaveCount(0);
});
