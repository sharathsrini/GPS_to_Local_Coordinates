"""Where shortcuts with frames break. Writes examples/limits.json and the README tables.

    python examples/limits.py            measure, save, update the README
    python examples/limits.py --check    measure, and fail if anything has changed
"""
import json
import sys
from pathlib import Path

import numpy as np

from frames import Site

HERE = Path(__file__).resolve().parent
SAVED, README = HERE / "limits.json", HERE.parent / "README.md"
MARKS = "<!-- limits:begin -->", "<!-- limits:end -->"
RUNS = 200
DISTANCES, LATITUDES = (10, 100, 1_000, 10_000, 100_000), (0, 30, 50, 70, 85)


def three(values):
    return [float(v) for v in np.percentile(values, [50, 10, 90])]


def shortcut():
    """200 places on the ground per cell, in random directions from an invented site."""
    out = {}
    for lat in LATITUDES:
        site = Site(lat, 20.0)
        for distance in DISTANCES:
            way = np.random.default_rng(0).uniform(0, 2 * np.pi, RUNS)
            flat = distance * np.column_stack([np.cos(way), np.sin(way), np.zeros(RUNS)])
            place = site.world(flat)
            exact = site.local(place[0], place[1], 0.0)
            off = np.linalg.norm(site.shortcut(place[0], place[1]) - exact[:, :2], axis=1)
            out[f"{lat},{distance}"] = {"off": three(off), "drop": three(-exact[:, 2])}
    return out


def heading():
    """The same 1° mistake in 200 random headings, at three distances."""
    rng = np.random.default_rng(1)
    out = {}
    for distance in (10, 50, 200):
        h, way = rng.uniform(-np.pi, np.pi, (2, RUNS))
        right = distance * np.exp(1j * (h + way))
        wrong = distance * np.exp(1j * (h + way + np.radians(1)))
        out[str(distance)] = three(abs(right - wrong))
    return out


def chain(steps=10_000):
    """200 chains of random 3D turns and 1 m steps, against the same chain in more exact numbers."""
    rng = np.random.default_rng(2)
    kinds = {"float64": np.float64, "float32": np.float32, "float32, straightened every 100": np.float32}
    exact_turn = np.tile(np.eye(3, dtype=np.longdouble), (RUNS, 1, 1))
    exact_at = np.zeros((RUNS, 3), np.longdouble)
    turns = {k: np.tile(np.eye(3, dtype=t), (RUNS, 1, 1)) for k, t in kinds.items()}
    at = {k: np.zeros((RUNS, 3), t) for k, t in kinds.items()}

    def times(a, b):
        return np.einsum("nij,njk->nik", a, b)

    for n in range(steps):
        q = rng.normal(size=(RUNS, 4)).astype(np.longdouble)
        q /= np.sqrt((q * q).sum(axis=1, keepdims=True))
        w, x, y, z = q.T
        turn = np.stack([
            1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
            2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
            2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
        ], axis=-1).reshape(RUNS, 3, 3)
        exact_at += exact_turn[:, :, 0]
        exact_turn = times(exact_turn, turn)
        for k, t in kinds.items():
            at[k] += turns[k][:, :, 0]
            turns[k] = times(turns[k], turn.astype(t))
            if "straight" in k and n % 100 == 99:
                u, _, v = np.linalg.svd(turns[k])
                turns[k] = u @ v
    out = {}
    for k in kinds:
        off = np.sqrt(((at[k] - exact_at) ** 2).sum(axis=1).astype(float))
        angle = np.degrees(np.sqrt(((turns[k] - exact_turn) ** 2).sum(axis=(1, 2)).astype(float)) / np.sqrt(2))
        out[k] = {"off": three(off), "angle": three(angle)}
    return out


def size(metres):
    """A length in words a person would use."""
    for limit, unit, name in ((1e-10, 1e-12, "pm"), (1e-6, 1e-9, "nm"), (1e-3, 1e-6, "µm"), (1e-2, 1e-3, "mm"), (1, 1e-2, "cm"), (1e3, 1, "m"), (1e99, 1e3, "km")):
        if metres < limit:
            value = metres / unit
            return f"{value:.2g} {name}" if value < 10 else f"{value:.0f} {name}"


def spread(v):
    return f"{size(v[0])} ({size(v[1])}–{size(v[2])})"


def render(data):
    far = [f"{d:,} m" if d < 1000 else f"{d // 1000} km" for d in DISTANCES]
    lines = [
        f"Each cell is {RUNS} random cases with fixed seeds: the median, then the 10th to 90th percentile in brackets.",
        "",
        "**The metres-per-degree shortcut**, against the exact way, by distance from the site:",
        "",
        "| Latitude | " + " | ".join(far) + " |", "|--:|" + "--:|" * len(far),
    ]
    for lat in LATITUDES:
        lines.append(f"| {lat}° | " + " | ".join(spread(data["shortcut"][f"{lat},{d}"]["off"]) for d in DISTANCES) + " |")
    a, b = data["shortcut"]["50,1000"]["off"][0], data["shortcut"]["50,10000"]["off"][0]
    lines += [
        "",
        f"*Why it fails:* lines of longitude lean towards each other on the way to the pole, and the shortcut takes them as parallel. "
        f"The error grows with the square of the distance: at 50°, ten times further is {b / a:.0f} times worse. Near a pole it is useless.",
        "",
        "**What I did not expect.** At the equator the shortcut is almost perfect for east and north, and still wrong for height. "
        "A flat map does not fall away with the Earth. The ground does, by about the same amount at every latitude:",
        "",
        "| Distance from the site | " + " | ".join(far) + " |", "|---|" + "--:|" * len(far),
        "| The ground is lower than the flat map by | " + " | ".join(size(data["shortcut"][f"50,{d}"]["drop"][0]) for d in DISTANCES) + " |",
        "| East and north are off by, at 50° | " + " | ".join(size(data["shortcut"][f"50,{d}"]["off"][0]) for d in DISTANCES) + " |",
        "| East and north are off by, at the equator | " + " | ".join(size(data["shortcut"][f"0,{d}"]["off"][0]) for d in DISTANCES) + " |",
        "",
        "At 1 km that is enough to stop a small robot at a kerb that is not there. If robots share heights across a large site, use the exact way.",
        "",
        "**A heading that is wrong by 1°:**",
        "",
        "| Distance to the point | " + " | ".join(f"{d} m" for d in (10, 50, 200)) + " |", "|---|--:|--:|--:|",
        "| It lands wrong by | " + " | ".join(size(data["heading"][str(d)][0]) for d in (10, 50, 200)) + " |",
        "",
        "*Why it matters:* the error grows with distance and nothing cancels it. The spread is zero, because it is the same in every direction.",
        "",
        "**Chaining 10,000 random 3D poses**, each 1 m long:",
        "",
        "| Numbers | Position is off by | Direction is off by |", "|---|--:|--:|",
    ]
    for k, row in data["chain"].items():
        lines.append(f"| {k} | {spread(row['off'])} | {row['angle'][0]:.1g}° ({row['angle'][1]:.1g}–{row['angle'][2]:.1g}) |")
    plain, straight = data["chain"]["float32"]["off"][0], data["chain"]["float32, straightened every 100"]["off"][0]
    lines += [
        "",
        f"*Why it drifts:* every product is rounded, and the next one builds on it. Straightening the rotation every 100 steps "
        f"{'helped the position by a factor of ' + format(plain / straight, '.1f') if plain > 1.1 * straight else 'hardly helped here'}. "
        "It keeps the matrix a rotation, but it cannot know which way was right. With ordinary 64-bit numbers none of this matters.",
    ]
    return "\n".join(lines)


def block(page):
    return page.split(MARKS[0])[1].split(MARKS[1])[0].strip()


if __name__ == "__main__":
    data = {"shortcut": shortcut(), "heading": heading(), "chain": chain()}
    if "--check" in sys.argv:
        saved = json.loads(SAVED.read_text())
        for part in ("shortcut", "heading"):
            assert data[part].keys() == saved[part].keys()
        for k in saved["shortcut"]:
            assert np.allclose(data["shortcut"][k]["off"], saved["shortcut"][k]["off"], rtol=1e-3, atol=1e-7), k
            assert np.allclose(data["shortcut"][k]["drop"], saved["shortcut"][k]["drop"], rtol=1e-3, atol=1e-7), k
        assert all(np.allclose(data["heading"][k], saved["heading"][k]) for k in saved["heading"])
        for k in saved["chain"]:  # rounding differs between machines, its size does not
            assert 0.5 < data["chain"][k]["off"][0] / saved["chain"][k]["off"][0] < 2, k
        assert block(README.read_text(encoding="utf-8")) == render(saved), "the README is out of date"
        print("The README matches.")
    else:
        SAVED.write_text(json.dumps(data, indent=1) + "\n")
        page = README.read_text(encoding="utf-8")
        if MARKS[0] in page:
            page = page.replace(page.split(MARKS[0])[1].split(MARKS[1])[0], "\n" + render(data) + "\n")
            README.write_text(page, encoding="utf-8")
        print(render(data))
