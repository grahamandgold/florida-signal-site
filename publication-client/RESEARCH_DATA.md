# Research data: what each tool reads, and the rules for counting

Last reviewed Dec. 26, 2026.

| Tool | Source | Built or live | Window | Area | Known limits |
|---|---|---|---|---|---|
| Compare neighborhoods, Filing trends table, homepage activity chart and previews | Public permit records, through `research_data.py` | Rebuilt once a day into `research-data.json` | May 1, 2026 to the last full day collected | Fort Lauderdale, 86 association areas | Missing same-day permits Nov. 2–18, 2026 |
| Planning requests, Plans on vacant commercial land | City planning pre-applications, `atlas-20261212.json` | Fixed | June 16 – Dec. 11, 2026 | Fort Lauderdale | The planning feed (`pdmr`) has reported an error since Dec. 11 |
| Impact mentions | City permit detail text, `atlas-20261212.json` | Fixed | Sept. 14 – Dec. 12, 2026 | Fort Lauderdale | Only 18 of 87 December window and door records had detail text on Dec. 26 |
| Vacant land | County property types, `atlas-20261212.json` | Fixed | July 19, 2026 | Fort Lauderdale | Not a statement about availability or zoning |
| Homepage map, heat map | Public permit records | Live query | Last seven full days | Fort Lauderdale | Only filings with a location |
| Activity map pins | Public permit records | Live query | Newest 700 this month | Fort Lauderdale | A sample, and labeled as one |
| Filings by day | Public permit records | Live query | 14 calendar days | Fort Lauderdale | Days after the last full collection are marked "not yet" |
| Property values, common filings, contractors | `dashboard_cache` | Live query of a daily snapshot | All records on file | Fort Lauderdale | A property can appear more than once |
| Property lookup | County parcel service | Live query | Current county map, 2025 aerials | Broward County | The nearby list is a fixed sample |
| What's nearby | Permits, FAA cases, selected planning records | Live query | 7 days, 90 days, selected | Permits in Fort Lauderdale, FAA countywide | |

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

`client.py fetch` runs with every scheduled publishing check. After 6 a.m. Eastern, in the first ten minutes of an hour, it asks the public dashboard row whether records are newer than the published file. If so, it rebuilds the file, and the site publishes once. The schedule itself is unchanged.
