"""Join the tunnel results to the vehicle model and write the web app's JSON files.

    uv run python -m tunnel.sweep --couple      # after changing anything in this file

The aero map is the tunnel's own over the heights that were tested: forces are not rescaled and ride
heights are not shifted. Below the lowest tested height the tunnel has only one or two cells in the
gap and does not show the floor stalling, so there the floor's share follows an ASSUMED curve: flat
down to H_PEAK, then the illustrative roll-off of vehicle/aero.py:PeakedCurve. Any bouncing the
vehicle model predicts on that part of the map rests on this assumption, not on the tunnel. The vehicle (mass, springs, dampers) stays the illustrative set in config/eras/illustrative.toml with
each car's wheelbase and minimum mass, so a predicted onset speed says how THIS model car behaves
and nothing about a real one.
"""

import json
from dataclasses import asdict, replace

import numpy as np

from geometry.f1car import ERAS
from geometry.imported import CARS, ready
from tunnel.export import DATA, MAP, write_json
from vehicle.aero import AeroLag, PeakedCurve, TableMap
from vehicle.heave_pitch import find_onset
from vehicle.params import load_heave_pitch

from tunnel.sweep import RAW

# Minimum car mass without fuel, kg. From memory of the published regulations, not checked.
MASS = {"2021": 752.0, "2022": 798.0, "2023": 798.0, "2026": 768.0}
H_PEAK = 0.030           # m, assumed mean ride height below which the floor stalls (as in illustrative.toml)
H_ASSUMED = [0.0, 0.005, 0.010, 0.015, 0.020, 0.025, 0.030]
FLOOR = 1                # part tag
BOUNCE = {"gt": 3.0, "road": 1.6}   # Hz, ASSUMED natural frequency on the springs of the closed cars (the F1 set gives about 4)
KAPPA_DEFAULT = 0.6      # wheelbases, used when there is no usable step test


def aero_table(raw):
    n, m = len(raw["mean"]), len(raw["rake"])
    front, rear = np.full((n, m), np.nan), np.full((n, m), np.nan)
    for r in raw["runs"]:
        front[r["i"], r["j"]], rear[r["i"], r["j"]] = r["CzS_front"], r["CzS_rear"]
    if not (np.isfinite(front).all() and np.isfinite(rear).all()):
        raise ValueError("the sweep is incomplete")
    ff, fr = np.zeros(m), np.zeros(m)                    # the floor's share at the lowest tested height
    for r in raw["runs"]:
        if r["i"] == 0:
            fr[r["j"]] = r["CzS_tag_rear"][FLOOR]
            ff[r["j"]] = r["CzS_tag"][FLOOR] - fr[r["j"]]
    g = PeakedCurve(0.0, 1.0, H_PEAK).g(H_ASSUMED)[:, None]
    return TableMap(np.concatenate([H_ASSUMED, raw["mean"]]), np.array(raw["rake"]),
                    np.concatenate([front[0] - (1 - g) * ff, front]), np.concatenate([rear[0] - (1 - g) * fr, rear]))


def vehicle(e, table, lag):
    p = load_heave_pitch()
    m_s = MASS.get(e.key, getattr(e, "mass", 0)) - p.front.m_u - p.rear.m_u
    a = p.a / p.wheelbase * e.wheelbase
    f = BOUNCE.get(getattr(e, "kind", ""))
    if f:                                                 # softer springs, dampers scaled to keep the same damping ratio
        k0 = sum(x.k_s for x in (p.front, p.rear))
        k = m_s * (2 * np.pi * f) ** 2 / k0
        c = np.sqrt(k * m_s / p.m_s)
        soft = lambda x: replace(x, k_s=x.k_s * k, c_s=x.c_s * c)
        p = replace(p, front=soft(p.front), rear=soft(p.rear))
    return replace(p, m_s=m_s, I_y=p.I_y * (m_s / p.m_s) * (e.wheelbase / p.wheelbase) ** 2, a=a, b=e.wheelbase - a,
                   S=1.0, aero=table, lag=lag)


def step_is_usable(fit):
    """A real lag goes from -D to +D, so F = a - b exp(-s/k) has b = 2a > 0. A sudden change of shape also
    sends out a pressure pulse; if that dominates, b has the wrong sign or size and k is its decay time."""
    a, b, _ = fit
    return a > 0 and 0.5 < b / (2 * a) < 2.0


def couple(e):
    raw = json.loads((RAW / f"{e.key}.json").read_text())
    f = RAW / f"{e.key}_lag.json"
    kappa, source = KAPPA_DEFAULT, "assumed"
    if f.exists():
        lag = json.loads(f.read_text())
        if step_is_usable(lag["fit"]):
            kappa, source = lag["kappa"], "step test in the tunnel"
        else:
            source = "assumed; the tunnel step test only showed its own pressure pulse"
    table = aero_table(raw)
    p = vehicle(e, table, AeroLag(mode="convective", kappa=kappa, length=e.wheelbase))
    on = find_onset(p)
    more = {}
    if e.key not in MASS:                                 # a downloaded car: its own look, starting setup and arrow positions
        got = ready(e.key)
        tall, wing = float(got["look"]["v"][:, 2].max()), [q for q in got["parts"] if q.tag == 3]
        has = {q.tag for q in got["parts"]}
        more = dict(materials=raw["materials"], tyre_rr=raw["tyre_rr"], kind=e.kind, wings=dict(front=2 in has, rear=3 in has),
                    spec=dict(height=e.height, rake=e.rake, mass=e.mass, power=e.power, mu=e.mu), tall=tall, tail=float(got["look"]["v"][:, 0].max()))
        more["hubs"] = [dict(tag=5 if w["back"] else 4, side=w["side"], c=np.round(w["c"], 5).tolist(), axis=np.round(w["axis"], 5).tolist()) for w in e.wheels]
        if wing:
            more["rear_wing_x"] = float(wing[0].v[np.unique(wing[0].f), 0].mean() - e.wheelbase)
    num = lambda v: None if not np.isfinite(v) else round(float(v), 3)
    write_json(e.key, dict(
        key=e.key, label=e.label, note=e.note, paint=e.paint, accent=e.accent, wheelbase=e.wheelbase, tyre_r=e.tyre_r,
        nv=raw["nv"], ni=raw["ni"], groups=raw["groups"], runs=raw["runs"], dx=raw["dx"], map=MAP,
        grid=dict(mean=raw["mean"], rake=raw["rake"]),
        aero=dict(mean=table.mean.tolist(), rake=raw["rake"], front=table.front.tolist(), rear=table.rear.tolist()),
        vehicle=dict(m_s=p.m_s, I_y=p.I_y, a=p.a, b=p.b, rho=p.rho, front=asdict(p.front), rear=asdict(p.rear)),
        lag=dict(kappa=kappa, length=e.wheelbase, source=source),
        onset=dict(kind=on.kind, speed=num(on.speed), frequency=num(on.frequency)), **more))
    tot = (table.front + table.rear)[len(H_ASSUMED):]
    i, j = np.unravel_index(np.argmax(tot), tot.shape)
    print(f"{e.key}: highest measured CzS {tot[i, j]:.2f} m^2 at mean {raw['mean'][i] * 1e3:.0f} mm, rake {raw['rake'][j] * 1e3:.0f} mm; "
          f"lag {kappa:.2f} wheelbases ({source}); onset {on.kind} "
          + (f"at {on.speed * 3.6:.0f} km/h, {on.frequency:.1f} Hz" if on.kind != "none" else ""))


def couple_all(only=None):
    cars = ERAS + [ready(c.key)["car"] for c in CARS if ready(c.key)]
    done = [e for e in cars if (RAW / f"{e.key}.json").exists() and (DATA / e.key).is_dir()]   # only cars the app has
    for e in done:
        if only in (None, e.key):
            couple(e)
    (DATA / "index.json").write_text(json.dumps([dict(key=e.key, label=e.label) for e in done if (DATA / e.key / "car.json").exists()]))
