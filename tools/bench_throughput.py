"""Phase 0 hardware probe: how many lattice cells per second can this GPU update?

THIS IS NOT THE SOLVER. It is a throwaway D3Q19 BGK stream-and-collide kernel in
a fully periodic box: no bodies, no boundary conditions, no turbulence model, no
validation. Its only jobs are

  1. measure throughput (MLUPS = million lattice-cell updates per second), so the
     run-time estimates in PLAN.md are measured rather than guessed;
  2. find out how large a field Taichi's Metal backend can really allocate and
     address correctly (the addressing check below);
  3. compare memory layouts (array-of-structs vs struct-of-arrays).

The real solver lives in lbm/ and is written in Phase 2.

Usage (one size per process, because GPU fields are allocated once per process):
    uv run python tools/bench_throughput.py --n 256 --layout soa
Results are appended to tools/hardware_benchmark.json.
"""

import argparse
import json
import platform
import time
from pathlib import Path

import numpy as np
import taichi as ti

OUT = Path(__file__).with_name("hardware_benchmark.json")

# D3Q19 velocity set: rest, 6 axis neighbours, 12 edge neighbours.
C = np.array(
    [[0, 0, 0],
     [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
     [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0],
     [1, 0, 1], [-1, 0, -1], [1, 0, -1], [-1, 0, 1],
     [0, 1, 1], [0, -1, -1], [0, 1, -1], [0, -1, 1]],
    dtype=np.int32,
)
W = np.array([1 / 3] + [1 / 18] * 6 + [1 / 36] * 12, dtype=np.float64)
Q = 19
BYTES_PER_CELL = 2 * Q * 4  # two copies of 19 float32 populations


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, required=True, help="box is n x n x n cells")
    ap.add_argument("--layout", choices=["aos", "soa", "split"], default="soa",
                    help="aos/soa: all populations in ONE GPU buffer. split: scalar fields "
                         "spread over several buffers (SNode trees), --per-tree populations each")
    ap.add_argument("--per-tree", type=int, default=5)
    ap.add_argument("--seconds", type=float, default=4.0, help="target timing window")
    ap.add_argument("--no-save", action="store_true")
    args = ap.parse_args()
    n = args.n

    ti.init(arch=ti.metal, default_fp=ti.f32, default_ip=ti.i32, offline_cache=False)
    split = args.layout == "split"
    n_trees = 1
    if split:
        # One scalar field per population, grouped into separate SNode trees so
        # that no single GPU buffer exceeds 4 GB (see PLAN.md, "4 GB finding").
        class Bundle:  # ti.template() arguments must be weak-referenceable; a list is not
            def __init__(self):
                self.pop = [ti.field(ti.f32) for _ in range(Q)]

        f_a, f_b = Bundle(), Bundle()
        n_trees = 0
        for flds in (f_a.pop, f_b.pop):
            for start in range(0, Q, args.per_tree):
                fb = ti.FieldsBuilder()
                for fld in flds[start:start + args.per_tree]:
                    fb.dense(ti.ijk, (n, n, n)).place(fld)
                fb.finalize()
                n_trees += 1
    else:
        layout = ti.Layout.SOA if args.layout == "soa" else ti.Layout.AOS
        f_a = ti.Vector.field(Q, ti.f32, shape=(n, n, n), layout=layout)
        f_b = ti.Vector.field(Q, ti.f32, shape=(n, n, n), layout=layout)
    w = ti.Vector(list(W), dt=ti.f32)
    tau = 0.6  # arbitrary relaxation time; irrelevant to throughput

    @ti.func
    def pattern(i: ti.i32, j: ti.i32, k: ti.i32) -> ti.f32:
        # Deterministic, spatially varying density. If addressing wrapped around
        # (e.g. a 32-bit byte offset overflowing past 4 GB) far cells would alias
        # near ones and read back the wrong value.
        return 1.0 + 1e-2 * ti.cast((i * 7 + j * 13 + k * 29) % 101, ti.f32) / 101.0

    @ti.func
    def get(f: ti.template(), q: ti.template(), i: ti.i32, j: ti.i32, k: ti.i32) -> ti.f32:
        r = 0.0
        if ti.static(split):
            r = f.pop[q][i, j, k]
        else:
            r = f[i, j, k][q]
        return r

    @ti.func
    def put(f: ti.template(), q: ti.template(), i: ti.i32, j: ti.i32, k: ti.i32, v: ti.f32):
        if ti.static(split):
            f.pop[q][i, j, k] = v
        else:
            f[i, j, k][q] = v

    @ti.kernel
    def init(f: ti.template()):
        for i, j, k in ti.ndrange(n, n, n):
            rho = pattern(i, j, k)
            for q in ti.static(range(Q)):
                put(f, q, i, j, k, w[q] * rho)

    @ti.kernel
    def step(src: ti.template(), dst: ti.template()):
        for i, j, k in ti.ndrange(n, n, n):
            fl = ti.Vector.zero(ti.f32, Q)
            rho = 0.0
            u = ti.Vector.zero(ti.f32, 3)
            for q in ti.static(range(Q)):
                # Pull streaming: population q arrives from the upwind neighbour.
                ip = (i - int(C[q, 0]) + n) % n
                jp = (j - int(C[q, 1]) + n) % n
                kp = (k - int(C[q, 2]) + n) % n
                fq = get(src, q, ip, jp, kp)
                fl[q] = fq
                rho += fq
                u += fq * ti.Vector([float(C[q, 0]), float(C[q, 1]), float(C[q, 2])])
            u /= rho
            usq = u.dot(u)
            for q in ti.static(range(Q)):
                cu = float(C[q, 0]) * u[0] + float(C[q, 1]) * u[1] + float(C[q, 2]) * u[2]
                feq = w[q] * rho * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * usq)
                fl[q] += (feq - fl[q]) / tau
            for q in ti.static(range(Q)):
                put(dst, q, i, j, k, fl[q])

    init(f_a)
    init(f_b)
    ti.sync()

    # --- addressing check: read back cells spread through the whole box ---------
    rng = np.random.default_rng(0)
    pts = rng.integers(0, n, size=(60, 3))
    pts = np.vstack([pts, [[0, 0, 0], [n - 1, n - 1, n - 1], [n - 1, 0, n - 1], [0, n - 1, 0]]])
    worst = 0.0
    for fld in (f_a, f_b):
        for i, j, k in pts:
            if split:
                got = np.array([fld.pop[q][int(i), int(j), int(k)] for q in range(Q)], dtype=np.float64)
            else:
                got = np.array(fld[int(i), int(j), int(k)].to_list(), dtype=np.float64)
            rho = 1.0 + 1e-2 * ((i * 7 + j * 13 + k * 29) % 101) / 101.0
            worst = max(worst, float(np.max(np.abs(got - W * rho))))
    addressing_ok = worst < 1e-6

    # --- conservation sanity check (small boxes only: needs a CPU copy) ---------
    mass_drift = None
    if n <= 128:
        def total(f):
            if split:
                return sum(x.to_numpy().astype(np.float64).sum() for x in f.pop)
            return f.to_numpy().astype(np.float64).sum()

        m0 = total(f_a)
        for _ in range(10):
            step(f_a, f_b)
            step(f_b, f_a)
        m1 = total(f_a)
        mass_drift = float(abs(m1 - m0) / m0)

    # --- timing -----------------------------------------------------------------
    for _ in range(2):  # warm-up, includes JIT compilation
        step(f_a, f_b)
        step(f_b, f_a)
    ti.sync()
    t0 = time.perf_counter()
    for _ in range(2):
        step(f_a, f_b)
        step(f_b, f_a)
    ti.sync()
    per_step = (time.perf_counter() - t0) / 4
    pairs = max(2, int(args.seconds / per_step / 2))
    t0 = time.perf_counter()
    for _ in range(pairs):
        step(f_a, f_b)
        step(f_b, f_a)
    ti.sync()
    dt = time.perf_counter() - t0
    steps = 2 * pairs
    mlups = n**3 * steps / dt / 1e6

    rec = {
        "kernel": "d3q19_bgk_periodic_two_lattice_f32 (benchmark only, not the solver)",
        "machine": platform.machine(),
        "taichi": ".".join(str(v) for v in ti.__version__),
        "backend": "metal",
        "n": n,
        "cells": n**3,
        "layout": args.layout,
        "gpu_buffers": n_trees,
        "largest_buffer_GB": round(n**3 * 4 * (args.per_tree if split else 2 * Q) / 1e9, 3),
        "field_bytes_GB": round(n**3 * BYTES_PER_CELL / 1e9, 3),
        "steps_timed": steps,
        "seconds": round(dt, 3),
        "mlups": round(mlups, 1),
        "addressing_ok": addressing_ok,
        "addressing_worst_abs_err": worst,
        "mass_drift_rel_20_steps": mass_drift,
    }
    print(json.dumps(rec, indent=2))
    if not args.no_save:
        data = json.loads(OUT.read_text()) if OUT.exists() else []
        data = [r for r in data if not (r["n"] == n and r["layout"] == args.layout)]
        data.append(rec)
        data.sort(key=lambda r: (r["layout"], r["n"]))
        OUT.write_text(json.dumps(data, indent=2) + "\n")


if __name__ == "__main__":
    main()
