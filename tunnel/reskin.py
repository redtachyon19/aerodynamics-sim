"""Put a downloaded car's drawn mesh into the app again without repeating its wind tunnel runs.

    uv run --with pillow --with scikit-image python -m geometry.imported w17    # prepare the new mesh
    uv run --with pillow python -m tunnel.reskin w17

For changes to how a car is drawn or split into pieces. Every new point takes the saved pressure of the nearest old one.
If the shape the tunnel saw has changed, run tunnel.sweep instead.
"""

import json
import sys

import numpy as np
from scipy.spatial import cKDTree

from geometry.f1car import WF, WR
from geometry.imported import ready
from tunnel.couple import RAW, couple_all
from tunnel.export import DATA, write_look


def reskin(key):
    d, got = DATA / key, ready(key)
    old = json.loads((d / "car.json").read_text())
    nv, a, b = old["nv"], *got["level"]
    raw = (d / "mesh.bin").read_bytes()
    v = np.frombuffer(raw, np.float32, nv * 3).reshape(-1, 3).astype(float)
    f = np.frombuffer(raw, np.uint32, old["ni"], nv * 12)
    wheel = np.zeros(nv, bool)
    for g in old["groups"]:
        if g["tag"] in (WF, WR):
            wheel[f[g["start"]:g["start"] + g["count"]]] = True
    n = np.frombuffer((d / "skin.bin").read_bytes(), np.int8, nv * 4).reshape(-1, 4)[:, :3] / 127
    # compare the car as it was modelled: the saved body is levelled, the saved wheels are not
    place = lambda v, n, wheel: np.column_stack([v[:, 0], v[:, 1], v[:, 2] + np.where(wheel, 0, a + b * v[:, 0]), 0.01 * n])
    look = got["look"]
    far, near = cKDTree(place(v, n, wheel)).query(place(look["v"], look["n"], look["wheel"]), workers=-1)
    runs = [(d / f"r{k}.bin").read_bytes() for k in range(len(old["runs"]))]
    for p in d.glob("m*.webp"):
        p.unlink()
    mesh, materials = write_look(got["car"], look)
    road = old["map"]["nx"] * old["map"]["ny"]
    for k, r in enumerate(runs):
        cp, rest = np.frombuffer(r, np.int8, nv)[near], r[nv:nv + road]
        (d / f"r{k}.bin").write_bytes(cp.tobytes() + rest + b"\0" * (-(len(cp) + road) % 2) + r[nv + road + (nv + road) % 2:])
    p = RAW / f"{key}.json"
    p.write_text(json.dumps(dict(json.loads(p.read_text()), groups=mesh["meta"], nv=len(mesh["v"]), ni=int(mesh["f"].size), materials=materials), indent=0))
    couple_all(key)
    print(f"{key}: {nv:,} -> {len(near):,} points; distance to the old point: median {np.median(far) * 1e3:.2f} mm, 99% {np.quantile(far, .99) * 1e3:.1f} mm")


if __name__ == "__main__":
    for key in sys.argv[1:]:
        reskin(key)
