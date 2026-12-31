"""Ride-height sweep for one or all cars, exported for the web app.

    uv run python -m tunnel.sweep                 # every car, default grid
    uv run python -m tunnel.sweep 2022 --dx 0.02  # one car
    uv run python -m tunnel.sweep --couple        # only redo the vehicle coupling (no GPU)
    uv run --with pillow python -m tunnel.sweep w17   # a downloaded car, after geometry.imported has prepared it

Raw results go to runs/<car>.json (git-ignored), web files to web/public/data/<car>/.
"""

import argparse
import json
import subprocess
import sys
import time
import warnings
from pathlib import Path

warnings.filterwarnings("ignore", category=SyntaxWarning)

from geometry.f1car import ERAS
from geometry.imported import CARS, ready

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "runs"
MEAN = [0.045, 0.060, 0.080, 0.105, 0.135]     # m, mean of front and rear ride height
RAKE = [0.0, 0.030]                            # m, rear minus front


def sweep(key: str, dx: float, settle=(5.0, 3.0), average=3.0):
    from geometry.f1car import build
    from lbm import solver as S
    from tunnel import export as X
    from tunnel.run import CarRun, Tunnel

    S.init()
    extra, MEAN = {}, globals()["MEAN"]
    if key in (c.key for c in CARS):
        got = ready(key)
        e, parts, MEAN = got["car"], got["parts"], got["car"].mean
        run = CarRun(parts, e.wheelbase, e.tyre_r, Tunnel(dx=dx, **e.tunnel), e.tyre_rr)
        mesh, materials = X.write_look(e, got["look"])
        extra = dict(materials=materials, tyre_rr=e.tyre_rr)
    else:
        e = next(x for x in ERAS if x.key == key)
        parts = build(e)
        run = CarRun(parts, e.wheelbase, e.tyre_r, Tunnel(dx=dx))
        mesh = X.write_mesh(key, parts)
    runs, t0 = [None] * (len(MEAN) * len(RAKE)), time.time()
    # Neighbouring points follow each other, so each run starts from a nearly right flow.
    order = [(i, j) for j in range(len(RAKE)) for i in (range(len(MEAN))[::-1] if j == 0 else range(len(MEAN)))]
    for n, (i, j) in enumerate(order):
        run.set_heights(MEAN[i] - RAKE[j] / 2, MEAN[i] + RAKE[j] / 2)
        c = run.run(settle[0] if n == 0 else settle[1], average, flow=True)
        k = i * len(RAKE) + j
        runs[k] = dict(i=i, j=j, **c, **X.write_run(key, k, run, mesh))
        print(f"{key} mean {MEAN[i] * 1e3:.0f} rake {RAKE[j] * 1e3:.0f} mm: CzS {c['CzS']:.2f} ± {c['CzS_err']:.2f} "
              f"(front {c['CzS_front']:.2f}) CxS {c['CxS']:.2f}  [{n + 1}/{len(order)}, {time.time() - t0:.0f} s]", flush=True)
    RAW.mkdir(exist_ok=True)
    (RAW / f"{key}.json").write_text(json.dumps(dict(runs=runs, groups=mesh["meta"], nv=len(mesh["v"]), ni=int(mesh["f"].size),
                                                     dx=dx, shape=run.tn.shape, mean=MEAN, rake=RAKE, **extra), indent=0))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("car", nargs="?")
    ap.add_argument("--dx", type=float, default=0.02)
    ap.add_argument("--couple", action="store_true")
    a = ap.parse_args()
    if a.car:
        sweep(a.car, a.dx)
    elif not a.couple:
        for e in ERAS:      # one process per car: GPU fields are allocated once per process
            subprocess.run([sys.executable, "-m", "tunnel.sweep", e.key, "--dx", str(a.dx)], check=True, cwd=ROOT)
    if a.couple or not a.car or a.car in (c.key for c in CARS):
        from tunnel.couple import couple_all
        couple_all(a.car)
