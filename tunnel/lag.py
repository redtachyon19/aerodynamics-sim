"""How long does the downforce take to follow a sudden change of ride height?

    uv run python -m tunnel.lag 2022

The car is stepped between two heights several times. The up and down responses are averaged and a
first-order lag  F(s) = F1 + (F0 - F1) exp(-s / kappa)  is fitted, s = air travel in wheelbases.
Writes runs/<car>_lag.json. tunnel.couple uses it only if the fit looks like a lag (step_is_usable).

STATUS: at dx = 25 mm none of the four cars gives a usable result. Moving the body in one time step
sends a pressure pulse through the tunnel that is ten or more times larger than the change being
measured. A smooth oscillation of the ride height is the way to get this number.
"""

import argparse
import json
import warnings

warnings.filterwarnings("ignore", category=SyntaxWarning)

import numpy as np
from scipy.optimize import curve_fit

SKIP = 0.08     # wheelbases ignored after each step: the pressure pulse from the sudden change


def measure(key, dx=0.025, h=(0.060, 0.090), rake=0.020, hold=2.5, repeats=6, every=20):
    from geometry.f1car import ERAS
    from lbm import solver as S
    from tunnel.run import Tunnel, era_run
    from tunnel.sweep import RAW

    S.init()
    run = era_run(next(e for e in ERAS if e.key == key), Tunnel(dx=dx))
    at = lambda m: run.set_heights(m - rake / 2, m + rake / 2)
    at(h[1])
    run.run(5.0, 0.5)
    n = int(hold * run.steps_per_length / every)
    s = (np.arange(n) + 1) * every / run.steps_per_length
    R = {0: [], 1: []}
    for k in range(2 * repeats):
        side = k % 2
        at(h[side])
        F = []
        for _ in range(n):
            run.s.step(every)
            F.append(run.coefficients(run.s.forces())["CzS"])
        R[side].append(F)
    lo, hi = np.array(R[0]), np.array(R[1])              # (repeat, time)
    if not (np.isfinite(lo).all() and np.isfinite(hi).all()):
        raise FloatingPointError("the flow blew up")
    # drop the first pair: it still carries the start-up
    resp = lo[1:] - hi[1:]                               # odd part of the two steps, one curve per pair
    f = lambda s, a, b, k: a - b * np.exp(-s / k)
    use = s > SKIP

    def fit(y):
        return curve_fit(f, s[use], y[use], p0=(y[-len(y) // 3:].mean(), 0.5, 0.5), bounds=([-9, -9, 0.02], [9, 9, 5]))[0]

    p = fit(resp.mean(0))
    rng = np.random.default_rng(0)
    boot = [fit(resp[rng.integers(0, len(resp), len(resp))].mean(0))[2] for _ in range(200)]
    out = dict(kappa=float(p[2]), kappa_err=float(np.std(boot)), low=h[0], high=h[1], rake=rake, dx=dx, pairs=len(resp),
               s=s.round(4).tolist(), low_mean=lo[1:].mean(0).round(4).tolist(), high_mean=hi[1:].mean(0).round(4).tolist(), fit=p.tolist())
    RAW.mkdir(exist_ok=True)
    (RAW / f"{key}_lag.json").write_text(json.dumps(out))
    print(f"{key}: kappa = {p[2]:.2f} ± {out['kappa_err']:.2f} wheelbases, step in (low - high) {p[0]:.3f}, amplitude {p[1]:.3f}", flush=True)
    print("  s, low-high:", [(round(float(a), 2), round(float(b), 3)) for a, b in zip(s[::n // 14], resp.mean(0)[::n // 14])])


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("car")
    ap.add_argument("--dx", type=float, default=0.025)
    a = ap.parse_args()
    measure(a.car, a.dx)
