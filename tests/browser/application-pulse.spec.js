const { test, expect } = require('./fixtures');

// Keep the reader page and its scripts real. Supply a deterministic record window
// and isolate the test from live city, calendar, tile and analytics services.
const cases = [
  { name: 'an interrupted second page', rows: 1000, failOffset: 1000, expected: 'Unavailable' },
  { name: 'an empty response contradicted by a mapped filing', rows: 0, mapped: true, expected: 'Unavailable' },
  { name: 'a verified empty window', rows: 0, expected: '0' },
  { name: 'two complete pages', rows: 1001, expected: '1,001' },
  { name: 'a window exactly at the display limit', rows: 6000, expected: '6,000' },
  { name: 'a truncated window', rows: 6001, expected: 'Unavailable' }
];

for (const scenario of cases) {
  test('application pulse handles ' + scenario.name, async ({ page, baseURL }) => {
    const siteOrigin = new URL(baseURL).origin;
    const filing = { applied_date: '2026-12-10' };
    await page.clock.setFixedTime(new Date('2026-12-11T17:00:00Z'));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/rest/v1/dashboard_cache') {
        return route.fulfill({ json: [{ payload: { stats: {} }, updated_at: '2026-12-11T12:00:00Z' }] });
      }
      if (url.pathname === '/rest/v1/permits') {
        if (url.searchParams.get('select') === 'applied_date') {
          const offset = Number(url.searchParams.get('offset'));
          const limit = Number(url.searchParams.get('limit'));
          if (offset === scenario.failOffset) return route.fulfill({ status: 503, body: '' });
          const count = Math.max(0, Math.min(limit, scenario.rows - offset));
          return route.fulfill({ json: Array(count).fill(filing) });
        }
        const mapped = scenario.mapped && url.searchParams.get('limit') === '700';
        return route.fulfill({ json: mapped ? [{ ...filing, permit_number: 'TEST-1' }] : [] });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
      if (url.origin === siteOrigin) return route.continue();
      return route.abort();
    });
    await page.goto('/fort-lauderdale/graphics/#today');
    const card = page.locator('#application-pulse');
    await expect(page.locator('#data-room-application-count')).toHaveText(scenario.expected);
    if (scenario.expected === 'Unavailable') {
      await expect(card.getByRole('heading')).toHaveText('Application count unavailable');
      await expect(card.locator('.graphic-pulse [title]')).toHaveCount(0);
      await expect(card).not.toContainText('LIVE QUERY');
    } else {
      await expect(card.getByRole('heading')).toContainText(scenario.expected);
      await expect(card.locator('.graphic-pulse [title]')).toHaveCount(14);
    }
  });
}
