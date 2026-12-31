"""Turn tunnel results into compact files for the web app (web/public/data/<car>/).

mesh.bin     float32 xyz per vertex, then uint32 triangle indices
r<k>.bin     per run: int8 Cp per vertex, underfloor map, streamlines
car.json     everything else: parts, runs, coefficients, layout of the binary files
"""

import json
import os
from pathlib import Path

import numpy as np
from scipy.ndimage import map_coordinates

from geometry.f1car import WF, WR
from tunnel.run import place_body

# TUNNEL_DATA: write somewhere else, so that a long sweep does not disturb the data the app is using
DATA = Path(os.environ.get("TUNNEL_DATA") or Path(__file__).resolve().parent.parent / "web" / "public" / "data")
CP_SCALE = 32.0                      # int8 = Cp * 32, so -4 .. +4
MAP = dict(nx=140, ny=36, x0=-1.2, x1=4.3, y1=1.0)


def crease_split(v, f):
    """Duplicate vertices shared by faces that point along different axes, for crisp edges."""
    t = v[f]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    ax = np.argmax(np.abs(n), 1)
    g = 2 * ax + (np.take_along_axis(n, ax[:, None], 1)[:, 0] > 0)
    key, inv = np.unique(f * 6 + g[:, None], return_inverse=True)
    return v[key // 6], inv.reshape(f.shape)


def build_mesh(parts):
    V, F, meta, nv, nf = [], [], [], 0, 0
    order = sorted(parts, key=lambda p: (p.tag, p.material))
    for p in order:
        v, f = crease_split(p.v, p.f) if p.sharp else (p.v, p.f)
        V.append(v)
        F.append(f + nv)
        if meta and meta[-1]["tag"] == p.tag and meta[-1]["material"] == p.material and p.tag not in (WF, WR):
            meta[-1]["count"] += f.size
        else:
            # wheels stay separate per side so that the app can spin each one
            side = float(np.sign(p.v[:, 1].mean())) if p.tag in (WF, WR) else 0.0
            meta.append(dict(tag=p.tag, material=p.material, start=nf * 3, count=int(f.size), side=side))
        nv, nf = nv + len(v), nf + len(f)
    return np.concatenate(V).astype(np.float32), np.concatenate(F).astype(np.uint32), meta


def vertex_normals(v, f):
    t = v[f].astype(float)
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    out = np.zeros_like(v, dtype=float)
    for k in range(3):
        np.add.at(out, f[:, k], n)
    return out / (np.linalg.norm(out, axis=1, keepdims=True) + 1e-20)


class Flow:
    """Time-mean fields of a run, sampled in metres in the tunnel frame (front axle at x = 0, ground z = 0)."""

    def __init__(self, run):
        self.tn = run.tn
        m = run.s.mean_fields()
        self.fluid = (run.s.flag.to_numpy() < 10).astype(np.float32)
        self.m = m * self.fluid[..., None]
        self.k = 2 / 3 / run.tn.u**2          # (rho - 1) -> Cp

    def _coords(self, p):
        q = np.array([p[:, 0] + self.tn.x_up, np.abs(p[:, 1]), p[:, 2]]) / self.tn.dx - 0.5
        return np.maximum(q, [[0], [0], [0]])

    def velocity(self, p):
        """u / U; solid cells count as zero velocity."""
        q = self._coords(p)
        v = np.stack([map_coordinates(self.m[..., a + 1], q, order=1, mode="nearest") for a in range(3)], -1) / self.tn.u
        v[:, 1] *= np.sign(p[:, 1])
        return v

    def cp(self, p):
        """Mean pressure coefficient using fluid cells only; also returns the fluid fraction."""
        q = self._coords(p)
        w = map_coordinates(self.fluid, q, order=1, mode="nearest")
        return self.k * map_coordinates(self.m[..., 0], q, order=1, mode="nearest") / np.maximum(w, 1e-3), w


def surface_cp(flow: Flow, p, n, both=False):
    """Pressure just off the surface: the first probe distance that is mostly in fluid.
    both: also try the other side, for sheets whose normals may point into the car."""
    out, done = np.zeros(len(p)), np.zeros(len(p), bool)
    for d in (1.0, 1.5, 2.2, 3.0) + ((-1.0, -1.5, -2.2) if both else ()):
        c, w = flow.cp(p + n * d * flow.tn.dx)
        use = ~done & (w > 0.35)
        out[use] = c[use]
        done |= use
    return out


def streamlines(flow: Flow, seeds, length=9.0, step=0.03, keep=3):
    p = np.array(seeds, float)
    P, S = [p.copy()], [np.ones(len(p))]
    alive = np.ones(len(p), bool)
    for _ in range(int(length / step)):
        v1 = flow.velocity(p)
        sp = np.linalg.norm(v1, axis=1)
        v2 = flow.velocity(p + 0.5 * step * v1 / np.maximum(sp, 0.05)[:, None])
        s2 = np.linalg.norm(v2, axis=1)
        alive &= (sp > 0.06) & (p[:, 0] < flow.tn.length - flow.tn.x_up - 1.4)
        p = p + np.where(alive[:, None], step * v2 / np.maximum(s2, 0.05)[:, None], 0)
        p[:, 2] = np.clip(p[:, 2], 0.004, flow.tn.height - 0.05)
        P.append(p.copy())
        S.append(s2)
    P, S = np.array(P)[::keep], np.array(S)[::keep]
    lines = []
    for i in range(len(seeds)):
        moved = np.linalg.norm(np.diff(P[:, i], axis=0), axis=1) > 1e-6
        n = 1 + int(np.argmin(moved)) if not moved.all() else len(moved) + 1
        if n > 12:
            lines.append((P[:n, i], S[:n, i]))
    return lines


def seed_points(wb, tall=False):
    s = [(-2.0, y, z) for z in (0.03, 0.07, 0.12, 0.2, 0.3, 0.42, 0.56, 0.72, 0.9, 1.1) for y in (0.02, 0.14, 0.27, 0.42, 0.58, 0.75, 0.95)]
    s += [(0.75, y, z) for z in (0.05, 0.10, 0.16) for y in (0.22, 0.32, 0.42, 0.52, 0.62, 0.72)]     # into the floor
    s += [(wb - 0.25, y, 0.09) for y in (0.1, 0.2, 0.3, 0.4)]                                       # diffuser
    if tall:
        s += [(-2.0, y, z) for z in (1.3, 1.5, 1.7, 1.9) for y in (0.02, 0.27, 0.58, 0.95)]
    return np.array(s, float)


def write_mesh(key, parts):
    d = DATA / key
    d.mkdir(parents=True, exist_ok=True)
    v, f, meta = build_mesh(parts)
    (d / "mesh.bin").write_bytes(v.tobytes() + f.tobytes())
    wheel = np.zeros(len(v), bool)
    for m in meta:
        if m["tag"] in (WF, WR):
            wheel[np.unique(f.reshape(-1)[m["start"]:m["start"] + m["count"]])] = True
    return dict(v=v, f=f, n=vertex_normals(v, f), wheel=wheel, meta=meta)


def write_look(car, look):
    """mesh.bin and the extra files of a downloaded car: skin.bin (int8 normals, then float32 uv) and its images."""
    d = DATA / car.key
    d.mkdir(parents=True, exist_ok=True)
    v, f = look["v"].astype(np.float32), look["f"]
    (d / "mesh.bin").write_bytes(v.tobytes() + f.tobytes())
    n = np.zeros((len(v), 4), np.int8)
    n[:, :3] = np.round(np.clip(look["n"], -1, 1) * 127)
    (d / "skin.bin").write_bytes(n.tobytes() + look["uv"].astype(np.float32).tobytes())
    out = []
    for k, (m, im) in enumerate(look["materials"]):
        if im is not None:
            im.save(d / f"m{k}.webp", quality=86)
        out.append(dict(m, map=im is not None))
    return dict(v=v, f=f, n=look["n"], wheel=look["wheel"], meta=look["meta"], both=True), out


def write_run(key, k, run, mesh):
    flow = Flow(run)
    hf, hr = run.h
    p = np.where(mesh["wheel"][:, None], mesh["v"], place_body(mesh["v"], hf, hr, run.wb))
    cp = np.clip(np.round(surface_cp(flow, p, mesh["n"], mesh.get("both", False)) * CP_SCALE), -127, 127).astype(np.int8)
    X, Y = np.meshgrid(np.linspace(MAP["x0"], MAP["x1"], MAP["nx"]), np.linspace(0.01, MAP["y1"], MAP["ny"]), indexing="ij")
    q = np.stack([X.ravel(), Y.ravel(), np.full(X.size, 0.6 * run.tn.dx)], -1)
    road = np.clip(np.round(flow.cp(q)[0] * CP_SCALE), -127, 127).astype(np.int8)
    lines = streamlines(flow, seed_points(run.wb, run.tn.height > 2.5))
    pts = np.concatenate([np.column_stack([a, s]) for a, s in lines])
    ipts = np.clip(np.round(pts * [2000, 2000, 2000, 8000]), -32767, 32767).astype(np.int16)
    pad = (-(len(cp) + len(road))) % 2
    (DATA / key / f"r{k}.bin").write_bytes(cp.tobytes() + road.tobytes() + b"\0" * pad + ipts.tobytes())
    return dict(lines=[len(a) for a, _ in lines], slab=np.round(slab_profile(run), 4).tolist())


def slab_profile(run):
    """Downforce per metre of car (as Cz*S per metre) against x, 5 cm bins from -1.3 to 4.4 m."""
    q = 0.5 * run.tn.u**2 / run.tn.dx**2 / 2
    x = (np.arange(run.tn.shape[0]) + 0.5) * run.tn.dx - run.tn.x_up
    return np.histogram(x, bins=np.linspace(-1.3, 4.4, 58), weights=-run.slab[..., 2].sum(0) / q)[0] / 0.1


def write_json(key, obj):
    (DATA / key / "car.json").write_text(json.dumps(obj, separators=(",", ":")))
