"""Make the road name and street line files from the Census road layers. Run by hand when the Census publishes a new year.

Source: TIGERweb Transportation (layers 2, 6 and 8), public domain, the same roads as broward.svg.
Usage: python3 road_names.py <folder with l2.json l6.json l8.json> <assets folder>. Each input is [[name, class, paths], ...].
An optional streets.json, [["N OCEAN BL", lon, lat], ...] from permit addresses, settles stretches the Census gives two names.
Every road gets a label point about every 1,200 feet, main roads every 500, with the road's direction, so any map can print names
without asking an outside service for a map of the reader's address.
"""
import json
import math
import re
import sys
from pathlib import Path

import research_data as D

X0, Y0 = -80.5, 25.95
STEP = {0: 360, 1: 150, 2: 360}  # Meters between labels. Main roads are closer, so a close-up always has one.
KX, KY = 111320 * math.cos(math.radians(26.14)), 110770  # Meters in a degree here.
KIND = {'S1100': 0, 'S1200': 1, 'S1400': 2}


def label(name):
    name = re.sub(r'^I- ?(\d+).*', r'I-\1', name)
    name = re.sub(r'^US Hwy (\d+)', r'US \1', name)
    name = name.replace('5Oth', '50th').replace('State Hwy A1A', 'A1A').replace('State Hwy ', 'SR ').replace('State Rd ', 'SR ')
    return "Florida's Turnpike" if 'Tpke' in name else name


def points(path, step):
    """Label points along one line: (lon, lat, angle on screen)."""
    m = [((x - X0) * KX, (y - Y0) * KY) for x, y in path]
    legs = [math.dist(a, b) for a, b in zip(m, m[1:])]
    total = sum(legs)
    if total < 70:
        return
    n = max(1, round(total / step))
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


def usual(folder):
    """How often each street name appears in local addresses, by 650-foot square."""
    file, seen = Path(folder) / 'streets.json', {}
    for name, lon, lat in json.loads(file.read_text()) if file.is_file() else []:
        key = name, round((lon - X0) * KX / 200), round((lat - Y0) * KY / 200)
        seen[key] = seen.get(key, 0) + 1

    def count(name, x, y):
        words = name.upper().split()
        start = ' '.join([*words[:-1], words[-1][:2]])
        return sum(seen.get((start, round(x / 200) + i, round(y / 200) + j), 0) for i in (-1, 0, 1) for j in (-1, 0, 1))
    return count


def main(folder, out):
    line = D.county(Path(__file__).resolve().parents[1])
    roads, taken, shared, address = {}, {}, {}, usual(folder)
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
                        cell = round((ax + (bx - ax) * k / steps) / 40), round((ay + (by - ay) * k / steps) / 40)
                        taken.setdefault(cell, name)
                        shared.setdefault(cell, set()).add(name)
            for x, y, angle in points(path, STEP[kind]):
                lon, lat = x / KX + X0, y / KY + Y0
                if not D.inside(lon, lat, line):
                    continue
                cells = [(round(x / 40) + i, round(y / 40) + j) for i in (-1, 0, 1) for j in (-1, 0, 1)]
                if route(name) and kind and any(taken.get(c, name) != name for c in cells):
                    continue
                near = roads.setdefault((name, kind), [])
                gap = 60 if kind == 1 else 150
                if any(abs(px - x) < gap and abs(py - y) < gap for px, py, _ in near[-40:]):
                    continue
                near.append((x, y, angle))
                taken.setdefault(cells[4], name)
    main = [(k, v) for k, v in list(roads.items()) if k[1] == 1 and not route(k[0])]
    # The Census gives some stretches a street type nobody there uses: N Ocean Dr, where every address says N Ocean Blvd.
    for (name, kind), pts in main:
        for full in ('Blvd', 'Dr', 'Ave', 'St', 'Rd', 'Ln'):
            other = f"{name.rsplit(' ', 1)[0]} {full}"
            moved = [p for p in roads[name, kind] if other != name and address(other, *p[:2]) >= 3 and not address(name, *p[:2])]
            if moved:
                roads[name, kind] = [p for p in roads[name, kind] if p not in moved]
                roads.setdefault((other, kind), []).extend(moved)
                for x, y, _ in moved:
                    shared.setdefault((round(x / 40), round(y / 40)), set()).add(other)
    # And some roads several street names. Keep the one local addresses use.
    for (name, kind), pts in list(roads.items()):
        if kind == 1 and not route(name):
            def beaten(x, y):
                near = {n for i in range(-2, 3) for j in range(-2, 3) for n in shared.get((round(x / 40) + i, round(y / 40) + j), ())} - {name}
                mine = address(name, x, y)
                return any(address(n, x, y) > mine and (n.split()[0] == name.split()[0] or not mine and address(n, x, y) > 2) for n in near)
            kept = []
            for q in pts:
                if not beaten(q[0], q[1]) and not any(abs(k[0] - q[0]) < 60 and abs(k[1] - q[1]) < 60 for k in kept):
                    kept.append(q)
            roads[name, kind] = kept
    roads = {k: v for k, v in roads.items() if v}
    head = {'version': 1, 'source': 'U.S. Census Bureau, TIGER/Line', 'west': X0, 'south': Y0}
    data = [[name, kind, pack(pts)] for (name, kind), pts in sorted(roads.items())]
    out = Path(out)
    for file, body in (('road-names.json', {'roads': data}), ('road-names-main.json', {'roads': [r for r in data if r[1] < 2]}), ('road-lines.json', {'lines': sorted(map(list, lines))})):
        (out / file).write_text(json.dumps({**head, **body}, separators=(',', ':')) + '\n')
        print(file, (out / file).stat().st_size)


if __name__ == '__main__':
    main(*sys.argv[1:])
