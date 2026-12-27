"""Make the road name and street line files from the Census road layers. Run by hand when the Census publishes a new year.

Source: TIGERweb Transportation (layers 2, 6 and 8), public domain, the same roads as broward.svg.
Usage: python3 road_names.py <folder with l2.json l6.json l8.json> <assets folder>. Each input is [[name, class, paths], ...].
Every road gets a label point about every 1,200 feet, with the road's direction, so any map can print names
without asking an outside service for a map of the reader's address.
"""
import json
import math
import re
import sys
from pathlib import Path

import research_data as D

X0, Y0, STEP = -80.5, 25.95, 360
KX, KY = 111320 * math.cos(math.radians(26.14)), 110770  # Meters in a degree here.
KIND = {'S1100': 0, 'S1200': 1, 'S1400': 2}


def label(name):
    name = re.sub(r'^I- ?(\d+).*', r'I-\1', name)
    name = re.sub(r'^US Hwy (\d+)', r'US \1', name)
    name = name.replace('5Oth', '50th').replace('State Hwy A1A', 'A1A').replace('State Hwy ', 'SR ').replace('State Rd ', 'SR ')
    return "Florida's Turnpike" if 'Tpke' in name else name


def points(path):
    """Label points along one line: (lon, lat, angle on screen)."""
    m = [((x - X0) * KX, (y - Y0) * KY) for x, y in path]
    legs = [math.dist(a, b) for a, b in zip(m, m[1:])]
    total = sum(legs)
    if total < 70:
        return
    n = max(1, round(total / STEP))
    for k in range(n):
        want = total * (k + .5) / n
        for (a, b), leg in zip(zip(m, m[1:]), legs):
            if want <= leg and leg:
                t = want / leg
                angle = -math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
                yield a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, round((angle + 90) % 180 - 90)
                break
            want -= leg


def thin(path, slack=8):
    """Drop bends smaller than about 25 feet."""
    if len(path) < 3:
        return path
    (ax, ay), (bx, by) = path[0], path[-1]
    length = math.dist(path[0], path[-1])
    off = [abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length if length else math.dist((x, y), path[0]) for x, y in path[1:-1]]
    k = max(range(len(off)), key=off.__getitem__)
    return thin(path[:k + 2], slack)[:-1] + thin(path[k + 1:], slack) if off[k] > slack else [path[0], path[-1]]


def pack(pts, unit=1e5):
    flat, px, py = [], 0, 0
    for x, y, *rest in pts:  # Each point is stored as its distance from the one before.
        x, y = round(x / KX * unit), round(y / KY * unit)
        flat += [x - px, y - py, *rest]
        px, py = x, y
    return flat


def main(folder, out):
    line = D.county(Path(__file__).resolve().parents[1])
    roads, taken = {}, {}
    rows = [r for n in (2, 6, 8) for r in json.loads((Path(folder) / f'l{n}.json').read_text()) if r[1] in KIND and not (r[1] == 'S1100' and r[0].startswith('State Hwy'))]  # I-95 is also State Road 9.
    route = lambda name: bool(re.match(r'(SR|US|A1A|I-)', name))
    # A street's own name wins over its route number on the same pavement.
    lines = set()
    for name, kind, paths in sorted(((label(a), KIND[b], c) for a, b, c in rows), key=lambda r: (r[1] == 0, route(r[0]) and r[1] != 0)):
        for path in paths:
            meters = [((x - X0) * KX, (y - Y0) * KY) for x, y in path]
            if kind == 2 and D.inside(*path[len(path) // 2], line):
                lines.add(tuple(pack(thin(meters), 4e4)))
            if kind == 1 and not route(name):  # Mark the whole street, so its route number isn't printed over it.
                for (ax, ay), (bx, by) in zip(meters, meters[1:]):
                    steps = max(1, int(math.dist((ax, ay), (bx, by)) // 25))
                    for k in range(steps + 1):
                        taken.setdefault((round((ax + (bx - ax) * k / steps) / 40), round((ay + (by - ay) * k / steps) / 40)), name)
            for x, y, angle in points(path):
                lon, lat = x / KX + X0, y / KY + Y0
                if not D.inside(lon, lat, line):
                    continue
                cells = [(round(x / 40) + i, round(y / 40) + j) for i in (-1, 0, 1) for j in (-1, 0, 1)]
                if route(name) and kind and any(taken.get(c, name) != name for c in cells):
                    continue
                near = roads.setdefault((name, kind), [])
                if any(abs(px - x) < 150 and abs(py - y) < 150 for px, py, _ in near[-40:]):
                    continue
                near.append((x, y, angle))
                taken.setdefault(cells[4], name)
    head = {'version': 1, 'source': 'U.S. Census Bureau, TIGER/Line', 'west': X0, 'south': Y0}
    data = [[name, kind, pack(pts)] for (name, kind), pts in sorted(roads.items())]
    out = Path(out)
    for file, body in (('road-names.json', {'roads': data}), ('road-names-main.json', {'roads': [r for r in data if r[1] < 2]}), ('road-lines.json', {'lines': sorted(map(list, lines))})):
        (out / file).write_text(json.dumps({**head, **body}, separators=(',', ':')) + '\n')
        print(file, (out / file).stat().st_size)


if __name__ == '__main__':
    main(*sys.argv[1:])
