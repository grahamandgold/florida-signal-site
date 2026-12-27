# Research data: what each tool reads, and the rules for counting

Last reviewed Dec. 26, 2026.

| On the site | Source | How it updates | Weak point |
|---|---|---|---|
| Homepage preview pictures, captions, activity chart and headline | Public permit records | Rebuilt overnight and every morning | GitHub starts jobs late |
| Research headline, ranking, neighborhood map, comparisons (7, 30, 90, 180 days) | Same file | Same | Same |
| Demolition and construction finding, filing timelines | Same rows, matched by exact address | Same | A shared address isn't proof of one project |
| Story research cards | Same file | Same | None of their own |
| Property lookup's nearby list | Permits (30 days), FAA (90 days), hand-picked planning requests | Same, except planning | Planning entries are chosen by hand |
| Homepage map, heat map | Public permit records | Live in the browser, for the file's last seven full days | Database timeouts show "unavailable," never zero |
| Activity map pins | Public permit records | Live, newest 700 in 31 days | A sample, and labeled as one |
| Filings by day | Public permit records | Live. Unfinished days read "not yet" | Same |
| Property values, common filings, contractors | `dashboard_cache` | Live. The backend rebuilds it daily | Backend job |
| What's nearby | Permits, FAA cases, hand-picked planning requests | Live, except planning | FAA hides itself if its source is stale |
| Address search in Nearby and Property lookup | Broward County parcel service (`address.js`) | Live, one request per whole address | County service |
| Road names and Nearby's street lines | Census TIGER/Line, stored on this site (`road_names.py`) | By hand when the Census publishes a new year | GPS spots never leave the browser, so Nearby can't use outside map tiles |
| Public meetings | City calendar service, checked against `city_calendar.json` | Every publishing run | The hand-checked list needs a look every 45 days |
| Planning layers, plans on vacant land | Private planning records | Held at the dates in `held_findings.json` | Needs the count feed in FINDINGS_INTERFACE.md |
| Impact mentions | Private permit descriptions | Held | Same |
| Vacant land | County parcel table | Held | Too large to count through the public connection |

## Counting rules

1. **One application, one count.** Since spring 2026 the records keep both a temporary number (`BLD-GEN-26110390`) and the final one (`BLD-RDEM-26110390`). They share a year, month and sequence number. Counting rows would roughly double demolition and dock filings.
2. **Start on May 1, 2026.** Older records were loaded in one batch and carry vaguer labels. Most 2025 dock and pool permits are typed "Structural Permit." By permit number, dock filings ran about 22 a month in 2025. By type label they look like six. A year-over-year chart would show a fourfold jump that didn't happen. Year-over-year comparisons open on their own in May 2027.
3. **Missing records are found from the city's numbering.** City numbers run in sequence each month. Eight or more in a row that never arrive make a dated gap. Any comparison that touches a gap shows both counts and no change.
4. **Equal lengths, complete days.** The last day used is the one before the latest collection run.
5. **Small numbers.** No percentage when the earlier count is under 20. Under 10 percent reads "about the same."
6. **Addresses are buildings.** Unit numbers are dropped, so a tower counts once.
7. **A failed refresh keeps yesterday's file, with yesterday's dates.** Nothing is shown as zero because a request failed.

## Filings and applications

"Filings" means every record in the city's permit system, including plan revisions, inspection documents and contractor paperwork. "Applications" means only the ten types of building work in `TYPES`. For Dec. 20–24, 2026 there were 952 filings, and 820 had a location. The other 132 had none, and most were contractor document updates.

## Refresh

1. The city's nightly report lands about 10:10 p.m. Eastern and mirrors in batches. Nothing is read between 9:50 and 11:15 p.m.
2. Any publishing run after that sees newer records and rebuilds. The first run after 5 a.m. rebuilds again even if nothing is new, which picks up corrections and added locations.
3. `data-refresh.yml` starts several times overnight and the hourly site check calls it too, because GitHub starts scheduled jobs hours late. Between Dec. 7 and Dec. 26, 2026 at least one of two scheduled jobs started between 11 p.m. and 5 a.m. on 18 of 20 nights.
4. The counts file, the nearby list and `findings.json` are published together or not at all. A new file is refused if it ends earlier than the published one or if more than 2 percent of older filings, locations or applications have vanished.
5. The last day shown is the one before the latest import. About 5 percent of a day's filings arrive the next night. An ordinary weekday far below its usual volume is held back too. City holidays are expected to be quiet.
6. A failure leaves the last verified files in place with their own dates.

## Health report

`python3 publication-client/refresh_health.py` prints it. The "Morning data refresh" workflow puts it in each run's summary, starts the publisher when records are waiting, and opens or closes one issue titled "Public data refresh needs attention." Source status comes from the existing `/api/data-health` feed.

## Impact mentions, recounted

Window and door work in Fort Lauderdale, filed Sept. 14 to Dec. 12, 2026. Recounted from the city records on Dec. 27, 2026, with the same two rules as every other number on Research.

| | First reported | Recounted | Why it changed |
|---|---|---|---|
| Applications | 370 | 333 | 408 permit numbers, but 75 applications hold a temporary number and a final one |
| With a description | 308 | 287 | Same rule |
| Mention impact | 224 | 208 | Same rule |
| Addresses | 190 | 155 | The database's own cleanup kept some condo units and ZIP codes, which gave 190. Counting buildings gave 156. One application listed its building twice, once with the street name cut short, which leaves 155 |

Rules: `research_data.identity` counts an application once, and `research_data.street` counts a building once. Never count this finding from `address_normalized` or from permit numbers. The neighborhood columns `window` and `impact` in `atlas-20261212.json` follow both rules. As a check, the daily research file gives the same 333 applications at 253 addresses for window and door work over these dates. `tests/test_research_data.py` holds the published figures.
