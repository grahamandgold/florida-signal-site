# Reviewed findings and homepage controls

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
