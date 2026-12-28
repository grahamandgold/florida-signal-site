const base = require('@playwright/test');

// Scheduled checks run against the public site. Exercise the analytics code
// without recording page views or mocked signup conversions as real traffic.
// Visits are counted by default on the public site. Tests start as a reader who has already said no, unless they are about counting.
const test = base.test.extend({
  newReader: [false, { option: true }],
  answeredAnalytics: [async ({ context, newReader }, use) => {
    if (!newReader) await context.addInitScript(() => { try { localStorage.setItem('florida-signal-analytics-asked-v1', String(Date.now())); } catch (_) {} });
    await use();
  }, { auto: true }],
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
