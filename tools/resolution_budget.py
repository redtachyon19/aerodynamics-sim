"""Phase 0 resolution and run-time budget for the virtual wind tunnel.

Everything here is arithmetic on a handful of stated inputs. Nothing is tuned.
Throughput is read from tools/hardware_benchmark.json (measured on this machine
by tools/bench_throughput.py); every other input is a constant below with a
comment saying where it came from.

    uv run python tools/resolution_budget.py            # print tables
    uv run python tools/resolution_budget.py --write    # also write resolution_budget.md

Key scaling laws (derived in PLAN.md section 3):
    cells            N     = V / dx^3
    steps per T_c          = (L / dx) / u_lb        (T_c = L / U, one car-length of flow)
    cell updates per run   = n_Tc * V * L / (u_lb * dx^4)
so memory grows like dx^-3 but run time like dx^-4.
"""

import argparse
import json
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).parent

# ----------------------------------------------------------------------------- hardware
RAM_GB = 24.0                # measured: sysctl hw.memsize (Apple M4 Pro, unified memory)
METAL_WORKING_SET_GB = 19.07  # measured: MTLDevice.recommendedMaxWorkingSetSize
METAL_MAX_BUFFER_GB = 14.30   # measured: MTLDevice.maxBufferLength
TAICHI_SAFE_BUFFER_GB = 4.0   # measured: fields in one >4 GB SNode tree read back wrong values
LATTICE_BUDGET_GB = 12.0     # ASSUMPTION: half of RAM for lattice fields, leaving room for
                             # macOS, Python, geometry and output buffers. A 10.9 GB lattice
                             # was allocated, addressed and timed successfully.
DERATE = 0.6                 # ASSUMPTION: the real solver (walls, LES, force sums, part tags)
                             # reaches 60% of the bare periodic-BGK benchmark. Phase 2 measures it.

# ----------------------------------------------------------------------------- lattice
Q3, Q2, F32 = 19, 9, 4
AUX = 1 + 1 + 16  # flag (u8) + part id (u8) + running mean of rho and u (4 x f32) for flow export
BYTES = {
    "two-lattice": 2 * Q3 * F32 + AUX,  # 170 B: read from A, write to B. Simple, what Phase 2 starts with.
    "in-place": Q3 * F32 + AUX,         # 94 B: AA-pattern / esoteric-pull streaming, one copy. Harder.
}

# ----------------------------------------------------------------------------- car (placeholders)
# Replaced by measurements of the actual downloaded model in Phase 3a.
CAR_L = 5.5         # m, overall length. APPROXIMATE typical 2022-era value (not directly regulated).
FLOOR_L = 3.5       # m, floor leading edge to diffuser exit. APPROXIMATE (about one wheelbase;
                    # the 2022 regulations cap wheelbase at 3.6 m).
CAR_W, CAR_H = 2.0, 0.95  # m, 2022 regulation maximum width and height.
A_FRONT_HALF = 0.75       # m^2, half of an ASSUMED ~1.5 m^2 frontal area. Phase 3 counts voxels instead.

# ----------------------------------------------------------------------------- run recipe
U_LB_FULL = 0.075   # lattice inflow speed, full-car runs  (lattice Mach = u*sqrt(3) = 0.13)
U_LB_FLOOR = 0.05   # floor runs: flow under the floor can reach ~2x freestream, so keep the
                    # LOCAL lattice Mach near 0.17 rather than 0.35.
N_TC_STANDALONE = 30  # ASSUMPTION: 10 car-lengths of flow to flush the start-up + 20 to average.
N_TC_SWEEP = 15       # ASSUMPTION: 5 to re-settle when restarting from a neighbouring ride
                      # height + 10 to average. Phase 3 checks this against the force error bars.


@dataclass
class Domain:
    key: str
    desc: str
    lx: float      # m
    ly: float      # m (half-width: every domain uses a symmetry plane at y = 0)
    lz: float      # m
    l_ref: float   # m, convective length
    u_lb: float
    a_front: float = A_FRONT_HALF

    @property
    def volume(self) -> float:
        return self.lx * self.ly * self.lz

    @property
    def blockage(self) -> float:
        return self.a_front / (self.ly * self.lz)


DOMAINS = [
    Domain("full", "(a) full car, low blockage: 0.75 L ahead, 1.5 L behind",
           18.0, 3.0, 3.0, CAR_L, U_LB_FULL),
    Domain("floor", "(b) floor-focused, whole car in a tight box: 1.5 m ahead, 2 m behind",
           9.0, 1.5, 1.4, CAR_L, U_LB_FLOOR),
]
GAPS_MM = [10, 20, 30, 50]


def measured_mlups() -> float:
    data = json.loads((HERE / "hardware_benchmark.json").read_text())
    # Only the "split" layout (struct-of-arrays spread over several <4 GB buffers) is
    # usable at production size: single-buffer layouts mis-address above 4 GB and the
    # array-of-structs layout is ~1.8x slower. Take the slowest valid large-box result.
    ok = [r for r in data if r["layout"] == "split" and r["addressing_ok"] and r["cells"] >= 256**3]
    if not ok:
        raise SystemExit("no valid split-layout benchmark at >= 256^3; run tools/bench_throughput.py first")
    return min(r["mlups"] for r in ok)


def hours(dom: Domain, dx: float, n_tc: float, mlups: float) -> float:
    updates = n_tc * dom.volume * dom.l_ref / (dom.u_lb * dx**4)
    return updates / (mlups * 1e6) / 3600


def table(headers, rows) -> str:
    out = ["| " + " | ".join(headers) + " |", "|" + "|".join("---" for _ in headers) + "|"]
    out += ["| " + " | ".join(str(c) for c in r) + " |" for r in rows]
    return "\n".join(out)


def build() -> str:
    raw = measured_mlups()
    mlups = raw * DERATE
    s = []
    s.append("# Resolution and run-time budget (generated by tools/resolution_budget.py)\n")
    s.append(f"- Hardware: Apple M4 Pro, {RAM_GB:.0f} GB unified memory; Metal working set "
             f"{METAL_WORKING_SET_GB} GB, max single buffer {METAL_MAX_BUFFER_GB} GB; "
             f"Taichi-safe buffer {TAICHI_SAFE_BUFFER_GB:.0f} GB (measured).")
    s.append(f"- Lattice memory budget: {LATTICE_BUDGET_GB:.0f} GB (assumption).")
    s.append(f"- Throughput: {raw:.0f} MLUPS measured (bare periodic D3Q19 BGK, f32) x {DERATE} "
             f"derating (assumption) = **{mlups:.0f} MLUPS** used below.")
    s.append("- Bytes per cell (D3Q19, float32): " + ", ".join(
        f"{k} {v} B -> max **{LATTICE_BUDGET_GB * 1e9 / v / 1e6:.0f} M cells**" for k, v in BYTES.items()) + ".")
    s.append("- All domains use a symmetry plane (half the car).\n")

    s.append("## 1. Finest grid that fits in memory\n")
    rows = []
    for d in DOMAINS:
        for scheme, b in BYTES.items():
            n = LATTICE_BUDGET_GB * 1e9 / b
            dx = (d.volume / n) ** (1 / 3)
            rows.append([
                d.key, scheme, f"{d.lx:g} x {d.ly:g} x {d.lz:g}", f"{d.blockage * 100:.0f}%",
                f"{n / 1e6:.0f} M", f"{dx * 1e3:.1f}",
                *[f"{g / (dx * 1e3):.1f}" for g in GAPS_MM],
                f"{8 * dx * 1e3:.0f}",
                f"{hours(d, dx, N_TC_STANDALONE, mlups):.1f}",
            ])
    s.append(table(["domain", "storage", "size L x W/2 x H (m)", "blockage", "cells", "dx (mm)",
                    *[f"cells in {g} mm gap" for g in GAPS_MM], "gap with 8 cells (mm)",
                    f"hours/run ({N_TC_STANDALONE} T_c)"], rows))
    for d in DOMAINS:
        s.append(f"\n- {d.key}: {d.desc}; u_lb = {d.u_lb}.")

    s.append("\n## 2. Floor-focused domain: what each grid spacing costs\n")
    d = DOMAINS[1]
    rows = []
    for dx_mm in [10, 8, 6.4, 5.3, 4, 2.5, 1.25]:
        dx = dx_mm * 1e-3
        n = d.volume / dx**3
        mem = {k: n * b / 1e9 for k, b in BYTES.items()}
        fits = ("two-lattice" if mem["two-lattice"] <= LATTICE_BUDGET_GB
                else "in-place only" if mem["in-place"] <= LATTICE_BUDGET_GB else "NO")
        steps_tc = d.l_ref / dx / d.u_lb
        h = hours(d, dx, N_TC_SWEEP, mlups)
        rows.append([f"{dx_mm:g}", f"{n / 1e6:.0f} M", f"{mem['two-lattice']:.1f} / {mem['in-place']:.1f}",
                     fits, f"{steps_tc / 1e3:.0f} k", f"{h:.1f}" if h < 100 else f"{h:.0f}",
                     f"{h * 25 / 24:.1f}" if h * 25 / 24 < 100 else f"{h * 25 / 24:.0f}",
                     f"{30 / dx_mm:.1f}", f"{8 * dx_mm:g}"])
    s.append(table(["dx (mm)", "cells", "memory GB (two-lattice / in-place)", "fits in 12 GB?",
                    "steps per T_c", f"hours per point ({N_TC_SWEEP} T_c)", "days for a 5x5 map",
                    "cells in 30 mm gap", "gap with 8 cells (mm)"], rows))

    s.append("\n## 3. What 8 cells across a 10 mm gap would need (dx = 1.25 mm)\n")
    dx = 1.25e-3
    under = 7.0 * 1.2 * 0.4  # m^3: a refinement patch covering only the underfloor region
    rows = [
        ["whole floor-focused box, uniform", f"{d.volume / dx**3 / 1e9:.1f} G",
         f"{d.volume / dx**3 * BYTES['in-place'] / 1e9:.0f}"],
        ["underfloor patch only (7 x 1.2 x 0.4 m), i.e. with grid refinement", f"{under / dx**3 / 1e9:.1f} G",
         f"{under / dx**3 * BYTES['in-place'] / 1e9:.0f}"],
    ]
    s.append(table(["region at dx = 1.25 mm", "cells", "memory GB (in-place, best case)"], rows))

    s.append("\n## 4. 2D slice (D2Q9) for gap-resolution checks\n")
    s.append("Throughput for D2Q9 is not measured yet; the derated 3D figure is used as a "
             "conservative stand-in. Domain 8 m x 1 m around a 3.5 m floor section, u_lb = 0.05, 20 T_c.\n")
    rows = []
    for dx_mm in [2.0, 1.0, 0.5]:
        dx = dx_mm * 1e-3
        n = 8.0 * 1.0 / dx**2
        steps = 20 * FLOOR_L / dx / U_LB_FLOOR
        rows.append([f"{dx_mm:g}", f"{n / 1e6:.0f} M", f"{10 / dx_mm:g}", f"{steps / 1e6:.2f} M",
                     f"{n * steps / (mlups * 1e6) / 3600:.1f}"])
    s.append(table(["dx (mm)", "cells", "cells in 10 mm gap", "steps", "hours per point"], rows))

    s.append("\n## 5. Lattice <-> physical units (example)\n")
    U, nu = 70.0, 1.5e-5  # m/s (252 km/h) and air kinematic viscosity at ~20 C
    for d, dx_mm in [(DOMAINS[0], 12.0), (DOMAINS[1], 6.4)]:
        dx = dx_mm * 1e-3
        dt = dx * d.u_lb / U
        re = U * CAR_L / nu
        nu_lb = nu * dt / dx**2
        s.append(f"- {d.key}, dx = {dx_mm} mm, u_lb = {d.u_lb}, U = {U:g} m/s: dt = dx*u_lb/U = "
                 f"{dt * 1e6:.2f} us; 1 s of real time = {1 / dt / 1e3:.0f} k steps; "
                 f"true Re_L = {re:.1e} would need nu_lb = {nu_lb:.1e} (tau - 0.5 = {3 * nu_lb:.1e}): "
                 f"far below what the grid resolves, hence LES and a reduced effective Re.")
    return "\n".join(s) + "\n"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--write", action="store_true")
    args = ap.parse_args()
    text = build()
    print(text)
    if args.write:
        (HERE / "resolution_budget.md").write_text(text)
