const { test, expect } = require("./fixtures");

const checked = "2026-12-11T17:00:00Z";
const stale = "2026-07-17T12:00:00Z";
const empty = "No upcoming meetings from the city boards we track on Legistar in the next 30 days.";
const unavailable = "Official calendar data is unavailable.";
const industry = {
  title: "Industry workshop", category: "industry", source: "Industry association",
  date: "2026-12-15", time: "9:00 AM", status: "scheduled", verified_at: stale
};
const commission = {
  title: "City Commission", category: "government", source: "Fort Lauderdale Legistar",
  date: "2026-12-15", time: "1:30 PM", status: "scheduled", verified_at: checked
};

const cases = [
  { name: "complete empty plus stale industry listing", count: 0, rows: [industry], expected: empty },
  { name: "legacy complete empty plus stale industry listing", rows: [industry], expected: empty },
  { name: "complete empty with a current industry listing", count: 0,
    rows: [{ ...industry, verified_at: checked }], expected: industry.title },
  { name: "partial plus stale industry listing", partial: true, count: null, rows: [industry], expected: unavailable },
  { name: "partial with a verified commission listing", partial: true, count: null,
    rows: [industry, commission], expected: commission.title },
  { name: "missing reported official meeting", count: 1, rows: [industry], expected: unavailable },
  { name: "stale complete empty", count: 0, rows: [industry], updated: stale, expected: unavailable }
];

for (const scenario of cases) {
  test("Data Room meeting card handles " + scenario.name, async ({ page, baseURL }) => {
    const origin = new URL(baseURL).origin;
    await page.clock.setFixedTime(new Date(checked));
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/meetings") {
        return route.fulfill({ json: {
          updated_at: scenario.updated || checked, partial: Boolean(scenario.partial),
          official_calendar_complete: !scenario.partial, official_watched_count: scenario.count,
          meetings: scenario.rows, calendar_url: "https://fortlauderdale.legistar.com/Calendar.aspx"
        } });
      }
      if (url.pathname === "/rest/v1/dashboard_cache") {
        return route.fulfill({ json: [{ payload: { stats: {} }, updated_at: checked }] });
      }
      if (url.pathname.startsWith("/rest/v1/")) return route.fulfill({ json: [] });
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      if (url.origin === origin) return route.continue();
      return route.abort();
    });
    await page.goto("/fort-lauderdale/graphics/", { waitUntil: "networkidle" });
    const card = page.locator("#meetings-watch");
    await expect(card.locator(".graphic-card__dek")).toHaveText(scenario.expected);
    if (scenario.partial && scenario.expected === commission.title) {
      await expect(card.locator(".graphic-card__brand time")).toContainText("Partial calendar");
    }
  });
}
