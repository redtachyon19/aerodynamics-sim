"""Solver validation. Run one case per process:

    uv run python -m validation.cases cylinder 24
    uv run python -m validation.cases sphere 100 24
    uv run python -m validation.cases ahmed 25 0.02
    uv run python -m validation.cases --report

Each run appends its numbers to validation/results.json. Nothing here is tuned to match.
"""

import argparse
import json
import time
import warnings
from pathlib import Path

warnings.filterwarnings("ignore", category=SyntaxWarning)
import numpy as np

from lbm import solver as S
from lbm.lattice import D2Q9, D3Q19

OUT = Path(__file__).with_name("results.json")

REFERENCE = {
    # "checked": range found in published sources during this project;
    # "recalled": quoted from memory, not confirmed against the paper.
    "cylinder": {"St": (0.164, 0.168), "Cd": (1.37, 1.40), "Cl": (0.296, 0.355), "status": "checked",
                 "source": "St: Williamson & Roshko 1988 (0.164); spread of published Re = 100 computations"},
    "sphere100": {"Cd": (1.08, 1.09), "status": "recalled", "source": "Johnson & Patel 1999 / Clift et al."},
    "sphere300": {"Cd": (0.656, 0.671), "St": (0.134, 0.137), "status": "checked (0.671, St); 0.656 recalled",
                  "source": "Johnson & Patel 1999; DTIC ADA494935"},
    "ahmed25": {"Cd": (0.285, 0.31), "status": "recalled (0.285)", "source": "Ahmed et al. 1984"},
    "ahmed35": {"Cd": (0.26, 0.26), "status": "checked", "source": "Ahmed et al. 1984"},
}


def save(key, rec):
    data = json.loads(OUT.read_text()) if OUT.exists() else {}
    data[key] = rec
    OUT.write_text(json.dumps(data, indent=1) + "\n")
    print(key, json.dumps(rec))


def strouhal(sig, dt_conv):
    """Peak frequency, in cycles per convective time D/U, of a signal sampled every dt_conv."""
    x = (sig - sig.mean()) * np.hanning(len(sig))
    F = np.abs(np.fft.rfft(x, 16 * len(x)))
    return float(np.argmax(F) / (16 * len(x) * dt_conv))


def cylinder(D: float, U: float = 0.05):
    nx, ny = int(30 * D), int(24 * D)
    s = S.Solver(D2Q9, (nx, ny), U, U * D / 100, lo=["periodic"], hi=["periodic"])
    x, y = np.meshgrid(np.arange(nx) + 0.5, np.arange(ny) + 0.5, indexing="ij")
    s.set_body(np.hypot(x - 10 * D, y - 12 * D - 0.1 * D) - D / 2)
    every, t0, h = 20, time.time(), []
    n = int(120 * D / U / every)
    # Fine grids are so symmetric that shedding takes > 100 D/U to appear on its own, so it is
    # triggered by spinning the cylinder for the first 6 D/U. The spin is off long before averaging.
    s.set_wall_motion(0, omega=0.5 * U / (D / 2), centre=(10 * D, 12.1 * D))
    for i in range(n):
        if i == n // 20:
            s.set_wall_motion(0)
        s.step(every)
        h.append(s.forces().sum((0, 1)) / (0.5 * U * U * D))
    h = np.array(h)[int(0.65 * n):]
    save(f"cylinder_D{D:g}", dict(case="cylinder", cells=D, Cd=float(h[:, 0].mean()),
         Cl=float(np.ptp(h[:, 1]) / 2), St=strouhal(h[:, 1], every * U / D), seconds=round(time.time() - t0, 1)))


def sphere(Re: float, D: float, U: float = 0.05):
    nx, n = int(16 * D), int(8 * D)
    s = S.Solver(D3Q19, (nx, n, n), U, U * D / Re)
    g = [np.arange(m) + 0.5 for m in (nx, n, n)]
    x, y, z = np.meshgrid(*g, indexing="ij")
    s.set_body((np.sqrt((x - 5 * D) ** 2 + (y - n / 2) ** 2 + (z - n / 2 - 0.05 * D) ** 2) - D / 2).astype(np.float32))
    every, t0, h = 40, time.time(), []
    T = 30 if Re < 200 else 110
    m = int(T * D / U / every)
    for _ in range(m):
        s.step(every)
        h.append(s.forces().sum((0, 1)) / (0.5 * U * U * np.pi / 4 * D * D))
    dt = time.time() - t0
    h = np.array(h)[int(0.6 * m):]
    lat = h[:, 2]
    rec = dict(case=f"sphere{Re:g}", cells=D, Cd=float(h[:, 0].mean()), unsteadiness=float(lat.std()),
               blockage=round(np.pi / 4 / 64, 4), mlups=round(nx * n * n * m * every / dt / 1e6), seconds=round(dt, 1))
    if Re > 270:
        rec["St"] = strouhal(lat, every * U / D)
    save(f"sphere{Re:g}_D{D:g}", rec)


def ahmed(angle: float, dx: float, wall_cf: float = 0.002, U: float = 0.06, re_cell: float = 200.0):
    """Ahmed body (1044 x 389 x 288 mm, 50 mm clearance, stilts omitted), half domain.

    The road moves with the air. The experiment's fixed ground board has a thin boundary layer that this
    grid cannot represent; a no-slip road would grow one many times too thick. Inflow speed, viscosity
    (re_cell), Smagorinsky constant and wall model are the ones the cars run with (tunnel.run.Tunnel)."""
    from geometry.primitives import ahmed_mesh
    from lbm.sdf import MeshSDF
    L, W, H, gap = 1.044, 0.389, 0.288, 0.050
    v, f = ahmed_mesh(angle)
    size, x0 = (5.6, 0.95, 1.2), 1.4
    shape = tuple(int(round(a / dx)) for a in size)
    tri = v[f].copy()
    tri[..., 0] += x0
    tri[..., 2] += gap
    phi, tag = MeshSDF(shape)(tri / dx, np.zeros(len(f), int))
    s = S.Solver(D3Q19, shape, U, U / re_cell, cs=0.12, lo=["slip", "road"], hi=["slip", "slip"],
                 wall_u_lo=[0.0, U], sponge=int(0.5 / dx), wall_cf=wall_cf)
    s.set_body(phi, tag)
    area = 0.5 * W * H / dx**2
    every, t0, h = 40, time.time(), []
    Tc = L / dx / U
    n = int(24 * Tc / every)
    for i in range(n):
        s.step(every)
        h.append(s.forces().sum((0, 1)) / (0.5 * U * U * area))
    dt = time.time() - t0
    k = np.array(h)[n // 2:]
    b = np.array([q.mean(0) for q in np.array_split(k, 6)])
    save(f"ahmed{angle:g}_dx{dx * 1000:g}" + ("" if wall_cf else "_noslip"), dict(case=f"ahmed{angle:g}", wall="model" if wall_cf else "no-slip", cells=round(L / dx, 1), Cd=float(k[:, 0].mean()),
         Cd_err=float(b[:, 0].std(ddof=1) / 6**0.5), Cl=float(k[:, 2].mean()), Re_cell=re_cell,
         blockage=round(W * H / 2 / (size[1] * size[2]), 3),
         mlups=round(np.prod(shape) * n * every / dt / 1e6), seconds=round(dt, 1)))


def report():
    data = json.loads(OUT.read_text())
    lines = ["# Validation results", "", "Generated by `python -m validation.cases --report`.", "",
             "| Case | Cells across body | Quantity | Computed | Reference | Off by | Reference status |", "|---|---|---|---|---|---|---|"]
    for r in sorted(data.values(), key=lambda r: (r["case"], r["cells"])):
        ref = REFERENCE[r["case"]]
        for q in ("Cd", "Cl", "St"):
            if q in r and q in ref:
                lo, hi = ref[q]
                e = 0.0 if lo <= r[q] <= hi else (r[q] / (hi if r[q] > hi else lo) - 1) * 100
                rng = f"{lo:g}" if lo == hi else f"{lo:g}–{hi:g}"
                lines.append(f"| {r['case']} | {r['cells']:g} | {q} | {r[q]:.3f} | {rng} | "
                             f"{'in range' if e == 0 else f'{e:+.0f}%'} | {ref['status']} |")
    lines += ["", "Sources: " + "; ".join(f"**{k}** {v['source']}" for k, v in REFERENCE.items()) + "."]
    Path(__file__).with_name("RESULTS.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("args", nargs="*")
    ap.add_argument("--report", action="store_true")
    a = ap.parse_args()
    if a.report:
        report()
    else:
        S.init()
        {"cylinder": cylinder, "sphere": sphere, "ahmed": ahmed}[a.args[0]](*map(float, a.args[1:]))
