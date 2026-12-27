const { test, expect } = require("./fixtures");

const now = "2026-12-28T17:00:00Z", checked = "2026-12-27T00:30:00+00:00";
const hpb = { title: "Historic Preservation Board", date: "2027-01-04", time: "5:00 PM", starts_at: "2027-01-04T17:00:00-05:00",
  status: "scheduled", verified_at: checked, valid_days: 45, details_url: "https://www.fortlauderdale.gov/HPB", location: "" };
const cases = [
  { name: "a meeting checked on the city's page", rows: [hpb], title: hpb.title },
  { name: "a meeting that has started", rows: [{ ...hpb, date: "2026-12-28", starts_at: "2026-12-28T11:00:00-05:00" }] },
  { name: "a check that has expired", rows: [{ ...hpb, verified_at: "2026-10-01T00:00:00Z" }] },
  { name: "a cancelled meeting", rows: [{ ...hpb, status: "cancelled" }] },
  { name: "an empty calendar", rows: [] },
  { name: "a calendar that fails to load", failed: true }
];

for (const scenario of cases) {
  test("meeting card handles " + scenario.name, async ({ page, baseURL }) => {
    const origin = new URL(baseURL).origin, asked = [];
    await page.clock.setFixedTime(new Date(now));
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/meetings") asked.push(url.href);
      if (url.pathname === "/meetings/calendar.json") return scenario.failed ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { meetings: scenario.rows, calendar_url: "https://www.fortlauderdale.gov/" } });
      if (url.pathname === "/rest/v1/dashboard_cache") return route.fulfill({ json: [{ payload: { stats: {} }, updated_at: checked }] });
      if (url.pathname.startsWith("/rest/v1/")) return route.fulfill({ json: [] });
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      return url.origin === origin ? route.continue() : route.abort();
    });
    await page.goto("/fort-lauderdale/graphics/?embed=meetings-watch", { waitUntil: "networkidle" });
    const card = page.locator("#meetings-watch");
    if (scenario.title) await expect(card.locator(".graphic-card__dek")).toHaveText(scenario.title);
    else {
      await expect(card.locator(".graphic-card__dek")).not.toBeEmpty();
      await expect(card).not.toContainText(hpb.title);
    }
    expect(asked, "The card uses the checked calendar, not the raw feed").toEqual([]);
  });
}
