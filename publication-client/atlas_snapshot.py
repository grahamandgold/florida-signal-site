"""Compile the reviewed Dec 2026 neighborhood snapshot offline. No DB credentials.

1. Fetch the City's neighborhood layer (NEIGHBORHOODS_URL in app.js) to
   boundaries.json. Run this file with that path to get three read-only queries.
2. Run the generated SELECTs on the same reporting snapshot. Save JSON row
   arrays as parcel.json, planning.json and permit.json beside boundaries.json.
3. Re-run with a second argument, the destination JSON path. Review all dates,
   counts, matching methods and copy before refreshing a published edition.
Only aggregate data and public association geometry enter the reader.
"""

import json
import math
import re
import sys
from pathlib import Path


def project(x, y):
    def merc(v):
        return math.asinh(math.tan(math.radians(v)))

    return round((x + 80.5) * 10000), round(
        (merc(26.36) - merc(y)) * 4901 / (merc(26.36) - merc(25.92))
    )


def compile_snapshot(source, dest=None):
    import shapely

    data = json.loads(source.read_text())["features"]
    shapes = [shapely.geometry.shape(f["geometry"]) for f in data]
    assert len(shapes) == 86 and all(
        g.is_valid and g.geom_type in ("MultiPolygon", "Polygon") for g in shapes
    )
    values = ",".join(
        f"({i},st_geomfromtext('{shapely.to_wkt(g, rounding_precision=8)}',4326))"
        for i, g in enumerate(shapes)
    )
    if not dest:
        for name in ("permit", "parcel", "planning"):
            sql = Path(__file__).with_name("atlas-" + name + ".sql").read_text()
            (source.parent / (name + ".sql")).write_text(sql.replace("GEOMS", values))
        return
    rows = [{} for _ in shapes]
    for name in ("permit", "parcel", "planning"):
        arr = json.loads((source.parent / (name + ".json")).read_text())
        assert sorted(r["id"] for r in arr) == list(
            range(-1 if name == "permit" else 0, len(rows))
        )
        for item in arr:
            idx = item.pop("id")
            if idx < 0:
                # The database counts some condo units and ZIP-code spellings as separate addresses. Its 190 is really 155
                # buildings. The two window columns are recounted with research_data.applications and .street before they ship.
                assert item["window"] == 310 and item["impact"] == 190
                continue
            assert all(type(n) is int and n >= 0 for n in item.values())
            rows[idx].update(item)
    for i, (feature, shape, row) in enumerate(zip(data, shapes, rows)):
        official = feature["properties"]["OFFICIALNAME"].strip()
        name = re.sub(
            r" (?:Residential Association|(?:Civic |Homeowners |Home Owners |Improvement |Neighborhood |Residents |Community |Townhouse |Master )?Association|HOA|Neighborhood)(?:,? Inc\.?)?$",
            "",
            official,
        ).strip()
        row.update(name=name, official=official)
        assert (
            row["paired"] <= min(row["demo"], row["build"])
            and row["s"] <= row["h"]
            and row["impact"] <= row["window"]
            and row["overlap"] <= min(row["plans"], row["vc"])
        )
        row["x"], row["y"] = project(*shape.representative_point().coords[0])
        pieces = []
        for poly in shapely.get_parts(shape.simplify(0.000043)):
            for ring in [poly.exterior, *poly.interiors]:
                xy = [project(x, y) for x, y in ring.coords[:-1]]
                pieces.append("M" + " ".join(f"{x},{y}" for x, y in xy) + "Z")
        row["path"] = "".join(pieces)
    assert len({r["name"] for r in rows}) == len(rows)
    dest.write_text(json.dumps(rows, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    compile_snapshot(
        Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None
    )
