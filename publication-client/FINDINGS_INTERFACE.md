# Findings, reviewed findings and homepage controls

## findings.json: one source for every output

`https://thefloridasignal.com/findings.json` holds every recurring number and headline, rebuilt with the site. The homepage and the Research page read the same file. GrahamFetch graphics, newsletters, scripts, story tips and briefs should read it instead of counting again.

- `through`, `collected`, `built` and `next` say how current it is. `digest` matches the counts file.
- Each finding has an `id` that never changes (`applications.build.90`, `market.30`, `filings.7`, `both.90`), its dates, what was counted (`basis`), the ranking, and ready wording in `headline` and `change`.
- Use a finding only when `usable` is true. `hold` says why not.
- State a change only with the wording in `change`. If `comparable` is false, there is no change to report.
- "Applications" are never permits issued, work started or projects finished. `addresses` counts buildings once.
- Pictures that match the findings: `/assets/site-20261129/snapshots/neighborhoods.svg`, `heat.svg` and `nearby.svg`.

`findings.py` makes it with arithmetic and fixed sentences. No AI calls.

## Backend count feed (needed)

Planning requests, impact mentions and vacant land come from tables the public site can't read, and shouldn't. The site accepts counts instead. Add a `research` key to the `payload` of the public `dashboard_cache` row, in the job that already builds it:

```json
{
  "version": 1,
  "plans":  {"from": "YYYY-MM-DD", "through": "YYYY-MM-DD", "areas": {"Official association name": [parcels_with_requests, of_those_vacant_commercial]}},
  "impact": {"from": "YYYY-MM-DD", "through": "YYYY-MM-DD", "applications": 0, "described": 0, "mention": 0, "addresses": 0,
             "areas": {"Official association name": [addresses_with_window_applications, addresses_mentioning_impact]}},
  "land":   {"through": "YYYY-MM-DD", "areas": {"Official association name": [parcels, vacant_residential, vacant_commercial, vacant_industrial]}}
}
```

Use the queries in `atlas-planning.sql`, `atlas-permit.sql` and `atlas-parcel.sql` with rolling dates, and the names in `ftl-neighborhoods.geojson`. Leave out areas with zero. Counts only: no parcel numbers, names or addresses. `through` must be the last day fully collected. The site checks names, dates and totals, ignores a bad part, and shows a good one on the next rebuild. No site change is needed.

## How reviewed findings can join later

Agenda findings, review committee cases, project histories, planning decisions, commitments and infrastructure items should arrive the way stories do now: through the signed, editor-approved publication feed. No public page reads a private database.

Each finding needs:

```json
{
  "finding_id": "stable id",
  "revision_id": "changes with every edit",
  "kind": "agenda | review_case | project_history | planning_decision | infrastructure | revision | commitment",
  "headline": "plain sentence",
  "what_happened": "one or two sentences",
  "occurred_on": "YYYY-MM-DD",
  "checked_on": "YYYY-MM-DD",
  "area": {"city": "fort-lauderdale", "folio": "optional", "lat": 0, "lon": 0},
  "sources": [{"label": "record name", "url": "official address"}],
  "limits": "what the record does not show",
  "approved_by": "editor id",
  "article": "optional story id"
}
```

Rules: no `approved_by`, no display. A new `revision_id` takes down anything pinned to the old one, as `spotlight.json` and `story_places.json` do now. Property lookup can show findings by folio, and the "What the records reveal" section can list the newest three.

## Changing the homepage without code

- **Property feature:** edit `spotlight.json`.
- **Lead story:** the `FEATURED_ARTICLE_ID` setting, as before.
- **Street View for a story:** add a `street` block to its entry in `story_places.json`.
- **Clean Street View photo:** the `GOOGLE_MAPS_KEY` setting. Without it, readers get Google's standard viewer.
