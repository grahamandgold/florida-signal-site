const base = require('@playwright/test');

// Scheduled checks run against the public site. Exercise the analytics code
// without recording page views or mocked signup conversions as real traffic.
const test = base.test.extend({
  suppressAnalyticsWrites: [async ({ context }, use) => {
    await context.route('**/api/events', route => route.fulfill({
      status: 201,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ ok: true })
    }));
    await use();
  }, { auto: true }]
});

module.exports = { test, expect: base.expect };
