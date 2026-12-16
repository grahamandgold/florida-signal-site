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
    await context.route(/https:\/\/(?:[a-z0-9-]+\.)?(?:google-analytics\.com|googletagmanager\.com)\//, route => route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: '/* Automated checks never write Google Analytics traffic. */'
    }));
    await use();
  }, { auto: true }]
});

// The source shell still uses /. Test the full signed homepage on its actual route.
const readerHome = process.env.SITE_BASE_URL && require('../../publication-client/homepage.json').comingSoon
  ? '/preview/' : '/';
module.exports = { test, expect: base.expect, readerHome };
