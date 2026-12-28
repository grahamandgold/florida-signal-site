const { test, expect } = require("./fixtures");

function capturePageErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const publicPages = ["/", "/news/", "/development/", "/site-brief/", "/search/", "/research/", "/nearby/", "/meetings/", "/newsletters/",
  "/newsletters/condo-watch/", "/about/", "/advertise/", "/graphics/", "/graphics/permits-by-type/", "/graphics/new-construction/", "/graphics/activity-map/", "/privacy/", "/fort-lauderdale/neighborhoods/"];

for (const route of publicPages) {
  test(`${route} renders without an uncaught browser error`, async ({ page }) => {
    const errors = capturePageErrors(page);
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response && response.ok(), `${route} returned ${response && response.status()}`).toBeTruthy();
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForTimeout(1_000);
    expect(errors, errors.join("\n")).toEqual([]);
  });
}

test("no public page shows collector inventories, private desks or draft wording", async ({ page }) => {
  for (const route of publicPages) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect(page.locator("#source-health,.source-health,[data-source-feeds],.header-account,a[href*='/cms'],a[href^='/__editorial_review__']"), route).toHaveCount(0);
    await expect(page.locator("body"), route).not.toContainText(/authoritative SFTP|four times daily|coming soon|lorem ipsum|\bTBD\b/i);
  }
});

test('Fort Lauderdale loads the map, clustering and heat layers without a third-party script host', async ({page}) => {
  const errors = capturePageErrors(page);
  await page.route('https://unpkg.com/**',route=>route.abort());
  await page.goto('/fort-lauderdale/neighborhoods/', {waitUntil:'domcontentloaded'});
  expect(await page.evaluate(()=>[typeof window.L?.map,typeof window.L?.markerClusterGroup,typeof window.L?.heatLayer])).toEqual(['function','function','function']);
  expect(errors).toEqual([]);
});
