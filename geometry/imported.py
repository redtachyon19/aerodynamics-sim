"""Downloaded car models, prepared for the wind tunnel and the app.

    uv run --with pillow python -m geometry.imported          # all cars: runs/models/<key>.glb -> runs/models/<key>.pkl

Each model gives two meshes in the body frame of geometry/f1car.py:
  look    the drawn car: hidden parts removed, simplified, with its own textures.
  parts   what the air meets. A game model is a pile of open sheets, which has no inside. So the car is filled
          with small cubes, gaps under about 2 cm are sealed, everything the outside air cannot reach becomes solid, and the
          skin of that solid is the tunnel mesh. An open cockpit stays open. Wheels are plain closed tyres.
"""

import json
import pickle
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi

from geometry.f1car import BODY, FLOOR, FWING, RWING, WF, WR, Part
from geometry.primitives import loft

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "runs" / "models"
H = 0.008                                    # m, cube size of the sealed copy
F1 = dict(mean=[0.045, 0.060, 0.080, 0.105, 0.135], tunnel=dict(half_width=2.0, height=2.0))


@dataclass
class Imported:
    key: str
    label: str
    real_wb: float                           # m, published wheelbase: sets the scale
    tyre: str                                # material names, regular expressions
    glass: str
    mass: float                              # kg with driver, approximate published figures
    power: float                             # kW, approximate published figures
    mu: float                                # ASSUMED tyre grip
    kind: str                                # f1, gt, road
    mean: list
    tunnel: dict
    note: str
    rw: tuple = ()                           # rear wing of a closed car: everything behind x (from the rear axle) and above z
    top: float = 0                           # m above the road: anything higher is left out
    bay: tuple = ()                          # m behind the front axle: where to seal harder
    height: float = 50                       # mm, starting ride height and rake
    rake: float = 0
    paint: str = "#888888"
    accent: str = "#222222"
    turns: str = ""                          # what spins with a wheel (material names; node names for the Urus)
    wheelbase: float = 0.0
    tyre_r: float = 0.0
    tyre_rr: float = 0.0
    wheels: list = field(default_factory=list)


CARS = [
    Imported("w17", "2026 Mercedes W17", 3.40, r"tread|sidewall", r"$^", 768, 740, 1.75, "f1", F1["mean"], F1["tunnel"], "2026 rules: mostly flat floor, narrow body.", height=50, rake=30, turns=r"wheel_hub|tread|sidewall|discs|detail"),
    Imported("f2004", "2004 Ferrari F2004", 3.05, r"^Tyre", r"Glass_Clear|DAMAGE", 605, 650, 1.75, "f1", F1["mean"], F1["tunnel"], "2004 rules: stepped flat floor, high downforce wings.", height=50, rake=30, turns=r"^Tyre|^Rim|^Brake_Disk"),
    Imported("gt3", "2025 Ferrari 296 GT3", 2.66, r"MI_Tyre", r"Window|Glass", 1330, 440, 1.5, "gt", [0.050, 0.070, 0.095, 0.125, 0.160], dict(half_width=2.6, height=2.4), "GT3 racing car: flat floor, splitter, diffuser and a tall rear wing.", (0.35, 0.90), 1.27, height=70, rake=20, turns=r"Tyre|RIM|Disc"),
    Imported("svj", "Lamborghini Aventador SVJ Roadster", 2.70, r"^EXT_Tyre", r"GLASS", 1700, 566, 1.2, "road", [0.060, 0.080, 0.105, 0.135, 0.170], dict(half_width=2.6, height=2.4), "Open-top road car with a fixed rear wing.", (0.45, 0.80), bay=(1.9, 3.3), height=110, rake=0, turns=r"^(?!.*(aliper|brakes))"),
    Imported("urus", "2025 Lamborghini Urus SE", 3.00, r"$^", r"Red_Glass|\[0, 0, 0, 64\]", 2580, 588, 1.05, "road", [0.110, 0.140, 0.170, 0.200, 0.235], dict(half_width=3.0, height=3.0), "A tall SUV with no wings.", height=180, rake=0, turns=r"Wheel"),
]


# ---------------------------------------------------------------- reading

def load(car):
    """Every piece in tunnel axes (x back, y left-right, z up), scaled, front axle at x = 0, road at z = 0."""
    import trimesh
    s = trimesh.load(SRC / f"{car.key}.glb", process=False)
    R = np.array([[0, 0, -1], [-1, 0, 0], [0, 1, 0]], float)
    out, mats = [], {}
    for node in s.graph.nodes_geometry:
        M, g = s.graph[node]
        m = s.geometry[g]
        mt = getattr(m.visual, "material", None)
        name = f"{getattr(mt, 'name', '')}{list(map(int, mt.baseColorFactor)) if getattr(mt, 'baseColorFactor', None) is not None else ''}"
        A = R @ M[:3, :3]
        v = m.vertices @ A.T + R @ M[:3, 3]
        n = m.vertex_normals @ np.linalg.inv(A)
        n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-20
        f = np.asarray(m.faces)
        if np.linalg.det(A) < 0:
            f = f[:, ::-1]
        uv = getattr(m.visual, "uv", None)
        mats[id(mt)] = (name, mt)
        out.append(dict(v=v, n=n, f=f, uv=np.zeros((len(v), 2)) if uv is None else np.asarray(uv, float)[:, :2], m=id(mt), node=str(node)))
    return out, mats


def find_wheels(car, P, mats):
    rubber = [p for p in P if re.search(car.tyre, mats[p["m"]][0]) or (car.key == "urus" and re.search("Wheel", p["node"]))]
    pts = np.concatenate([p["v"][np.unique(p["f"])] for p in rubber])
    mid = (pts.min(0) + pts.max(0)) / 2
    W = []
    for back in (0, 1):
        for left in (0, 1):
            q = pts[((pts[:, 0] > mid[0]) == bool(back)) & ((pts[:, 1] > mid[1]) == bool(left))]
            lo, hi = q.min(0), q.max(0)
            W.append(dict(x=(lo[0] + hi[0]) / 2, r=max(hi[2] - lo[2], hi[0] - lo[0]) / 2, y0=lo[1], y1=hi[1], z=lo[2], back=back, side=1 if left else -1))
    k = car.real_wb / (W[2]["x"] - W[0]["x"])
    o = np.array([(W[0]["x"] + W[1]["x"]) / 2, mid[1], min(w["z"] for w in W)])
    for p in P:
        p["v"] = (p["v"] - o) * k
    for w in W:
        w.update(x=(w["x"] - o[0]) * k, r=w["r"] * k, y0=(w["y0"] - o[1]) * k, y1=(w["y1"] - o[1]) * k)
        axle(w, np.concatenate([p["v"][p["f"]] for p in rubber]))
    car.wheelbase, car.tyre_r, car.tyre_rr, car.wheels = float(car.real_wb), float((W[0]["r"] + W[1]["r"]) / 2), float((W[2]["r"] + W[3]["r"]) / 2), W
    return W


def axle(w, t):
    """The line the wheel really turns about. Front wheels lean (camber), so it is neither level nor at the height w["r"].
    The rubber is round, so its centre of area lies on the axle and the axle is the odd one out of its three main axes."""
    m = t.mean(1)
    t = t[(np.abs(m[:, 0] - w["x"]) < 1.1 * w["r"]) & (m[:, 1] > w["y0"] - 0.01) & (m[:, 1] < w["y1"] + 0.01)]
    a, m = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1), t.mean(1)
    c = a @ m / a.sum()
    E = np.linalg.eigh(((m - c) * a[:, None]).T @ (m - c))[1]
    d = E[:, np.argmax(np.abs(E[1]))]
    d = d * np.sign(d[1])
    w.update(c=c, axis=d, half=float(np.abs((t.reshape(-1, 3) - c) @ d).max()))


def in_wheel(w, v, grow=1.02, pad=0.05):
    q = v - w["c"]
    s = q @ w["axis"]
    out = s * w["side"]                       # along the axle, away from the car
    return (np.linalg.norm(q - s[:, None] * w["axis"], axis=1) < w["r"] * grow) & (out > -w["half"] - pad) & (out < w["half"] + 0.03)


def upright(w, v, grow=1.02, pad=0.05):
    """in_wheel for the plain level tyre that stands in the tunnel."""
    a, b = (w["y0"] - pad, w["y1"] + 0.03) if w["side"] > 0 else (w["y0"] - 0.03, w["y1"] + pad)
    return (np.hypot(v[:, 0] - w["x"], v[:, 2] - w["r"]) < w["r"] * grow) & (v[:, 1] > a) & (v[:, 1] < b)


def components(v, f):
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    _, inv = np.unique(np.round(v, 4), axis=0, return_inverse=True)
    inv = inv.ravel()
    g = inv[f]
    n = inv.max() + 1
    _, lab = connected_components(coo_matrix((np.ones(2 * len(g)), (np.r_[g[:, 0], g[:, 1]], np.r_[g[:, 1], g[:, 2]])), (n, n)), directed=False)
    return lab[g[:, 0]]


def sort_wheels(car, P, mats):
    """p["where"]: 0-3, the wheel a triangle turns with; 4-7, the wheel it is mounted at without turning (calipers,
    brake ducts); -1, the body. A loose piece belongs to a wheel if all of it lies inside.
    p["solid"]: what is sealed into the tunnel's body. Kept apart, so that how a wheel is drawn cannot change the
    shape that the saved tunnel runs were made with."""
    for p in P:
        f, v = p["f"], p["v"]
        lab, p["where"], p["solid"] = components(v, f), np.full(len(f), -1), np.ones(len(f), bool)
        still = 0 if re.search(car.turns, p["node"] if car.key == "urus" else mats[p["m"]][0]) else 4
        for i, w in enumerate(car.wheels):
            bad = np.zeros(lab.max() + 1, bool)
            np.logical_or.at(bad, lab, ~in_wheel(w, v)[f].all(1))
            p["where"][~bad[lab]] = i + still
            if not re.search("caliper", mats[p["m"]][0], re.I):
                bad[:] = False
                np.logical_or.at(bad, lab, ~upright(w, v)[f].all(1))
                p["solid"] &= bad[lab]


# ---------------------------------------------------------------- cubes

class Grid:
    def __init__(self, lo, hi, h):
        self.h, self.o = h, np.asarray(lo) - 6 * h
        self.shape = tuple(np.ceil((np.asarray(hi) - self.o) / h).astype(int) + 7)

    def index(self, p):
        return np.clip(((p - self.o) / self.h).astype(int), 0, np.array(self.shape) - 1)

    def paint(self, t, field):
        """Mark every cube a triangle passes through."""
        e = np.max(np.linalg.norm(t - np.roll(t, 1, axis=1), axis=2), axis=1)
        n = np.clip(np.ceil(e / (0.6 * self.h)).astype(int), 1, 4000)
        for k in np.unique(n):
            u = t[n == k]
            i, j = np.meshgrid(np.arange(k + 1), np.arange(k + 1), indexing="ij")
            use = i + j <= k
            b = np.stack([i[use], j[use], k - i[use] - j[use]], -1) / k
            for c in np.array_split(u, max(1, len(u) * len(b) // 4_000_000 + 1)):
                q = self.index(np.einsum("bk,tkd->tbd", b, c).reshape(-1, 3))
                field[q[:, 0], q[:, 1], q[:, 2]] = True


BALL = ndi.generate_binary_structure(3, 1)


def outside(wall):
    lab, _ = ndi.label(~wall)
    return lab == lab[0, 0, -1]


# ---------------------------------------------------------------- the two meshes

def tyre(w, car):
    R, h, yc, b = w["r"], (w["y1"] - w["y0"]) / 2, (w["y0"] + w["y1"]) / 2, 0.03
    th = 2 * np.pi * np.arange(64) / 64
    prof = [(-h, 0.02), (-h, R * .90), (-h + b * .4, R - b * .35), (-h + b, R), (h - b, R), (h - b * .4, R - b * .35), (h, R * .90), (h, 0.02)]
    return Part("wheel", *loft([np.stack([w["x"] + r * np.cos(th), np.full(64, yc + y), R + r * np.sin(th)], -1) for y, r in prof]), WR if w["back"] else WF, "tyre")


def solid(car, tris):
    from skimage import measure
    t = np.concatenate(tris)
    g = Grid(t.reshape(-1, 3).min(0), t.reshape(-1, 3).max(0), H)
    skin = np.zeros(g.shape, bool)
    g.paint(t, skin)
    c = [g.o[k] + (np.arange(g.shape[k]) + 0.5) * H for k in range(3)]
    X, Z = np.meshgrid(c[0], c[2], indexing="ij")
    for w in car.wheels:                     # whatever is inside a wheel belongs to the plain tyre
        disc = np.hypot(X - w["x"], Z - w["r"]) < 0.98 * w["r"]
        y = (c[1] > w["y0"] - 0.01) & (c[1] < w["y1"] + 0.02) if w["side"] > 0 else (c[1] > w["y0"] - 0.02) & (c[1] < w["y1"] + 0.01)
        skin &= ~(disc[:, None, :] & y[None, :, None])
    skin |= skin[:, ::-1] if abs(c[1][0] + c[1][-1]) < H else False
    if car.top:                              # radio aerials
        skin[:, :, c[2] > car.top] = False
    full = ~outside(ndi.binary_dilation(skin, BALL, 1))
    full = ndi.binary_erosion(full, BALL, 1) | skin
    # Cabins, engine bays and ducts that only leak through gaps under about 10 cm: fill them, starting from their middle.
    fat = ndi.binary_dilation(skin, BALL, 6)
    full |= ndi.binary_dilation(~fat & ~outside(fat), BALL, 9, mask=~skin)
    if car.bay:                              # an engine bay with vents too big for that
        fat = ndi.binary_dilation(skin, BALL, 11)
        core = ~fat & ~outside(fat)
        core[(c[0] < car.bay[0]) | (c[0] > car.bay[1])] = False
        full |= ndi.binary_dilation(core, BALL, 13, mask=~skin)
    # loose scraps are not part of the car
    lab, n = ndi.label(full, np.ones((3, 3, 3)))
    size = np.bincount(lab.ravel())
    size[0] = 0
    full &= size[lab] > 0.002 * size.max()
    # the underside is one sheet in many models: give it body, upwards
    low = np.argmax(full, 2)
    z = c[2][low]
    zone = full.any(2) & (z < 0.30) & (c[0][:, None] > 0.3) & (c[0][:, None] < car.wheelbase + 0.6)
    for k in range(4):
        i, j = np.nonzero(zone)
        full[i, j, np.minimum(low[i, j] + k, g.shape[2] - 1)] = True
    v, f, _, _ = measure.marching_cubes(ndi.gaussian_filter(full.astype(np.float32), 0.6), 0.42)
    v = (v + 0.5) * H + g.o
    a = v[f]
    if np.einsum("ij,ij->i", a[:, 0], np.cross(a[:, 1], a[:, 2])).sum() < 0:
        f = f[:, ::-1]
    return v, f, full, c


def level(car, full, c):
    """Height and slope of the underside between the axles: z = a + b x of the lowest broad surface."""
    wb = car.wheelbase
    X, Y = np.meshgrid(c[0], c[1], indexing="ij")
    use = full.any(2) & (np.abs(Y) < 0.22) & (X > 0.30 * wb) & (X < 0.80 * wb)
    z = c[2][np.argmax(full, 2)] - H / 2
    xs = np.linspace(0.30, 0.80, 11) * wb
    q = np.array([[(p + r) / 2, np.percentile(z[use & (X >= p) & (X < r)], 20)] for p, r in zip(xs[:-1], xs[1:])])
    b = np.median([(q[j, 1] - q[i, 1]) / (q[j, 0] - q[i, 0]) for i in range(len(q)) for j in range(i + 3, len(q))])
    b = float(np.clip(b, -0.002, 0.02))
    return float(np.percentile(q[:, 1] - b * q[:, 0], 30)), b


def tags(car, v, f):
    t = v[f]
    x, y, z = t.mean(1).T
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    nz = n[:, 2] / (np.linalg.norm(n, axis=1) + 1e-20)
    out, wb, y = np.full(len(f), BODY), car.wheelbase, np.abs(y)
    under = (x > car.tyre_r + 0.05) & (z < 0.30) & ((nz < -0.2) | (z < 0.06))
    out[under & (x < wb + 1.2)] = FLOOR
    if car.kind == "f1":
        out[(x < -car.tyre_r - 0.02) & ((y > 0.16) | (z < 0.12))] = FWING
        out[(x > wb + 0.12) & (z > 0.36) & ((y > 0.10) | (z > 0.50))] = RWING
    elif car.rw:
        out[(x > wb + car.rw[0]) & (z > car.rw[1])] = RWING
    return out


def picture(mt, size):
    """Base colour of a material: one image (tinted if needed) or one colour, plus shine."""
    from PIL import Image
    fac = np.array(mt.baseColorFactor if getattr(mt, "baseColorFactor", None) is not None else [255] * 4, float) / 255
    im = getattr(mt, "baseColorTexture", None)
    metal = 1.0 if mt.metallicFactor is None else float(mt.metallicFactor)
    rough = 1.0 if mt.roughnessFactor is None else float(mt.roughnessFactor)
    mr = getattr(mt, "metallicRoughnessTexture", None)
    if mr is not None:
        q = np.asarray(mr.convert("RGB").resize((64, 64)), float).reshape(-1, 3).mean(0) / 255
        rough, metal = rough * q[1], metal * q[2]
    a = getattr(mt, "alphaMode", None) or "OPAQUE"
    lin = lambda c: float(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    if im is not None:
        im = im.convert("RGBA" if a != "OPAQUE" else "RGB")
        im.thumbnail((size, size), Image.LANCZOS)
        if min(im.size) >= 2 and np.asarray(im, float).reshape(-1, len(im.getbands())).std(0).max() < 1.0:
            p = np.asarray(im, float).reshape(-1, len(im.getbands())).mean(0) / 255      # a plain texture is just a colour
            fac[:3] = [f * lin(c) for f, c in zip(fac[:3], p[:3])]
            fac[3] *= p[3] if len(p) > 3 else 1
            im = None
    return dict(color=[round(float(c), 4) for c in fac[:3]], opacity=round(float(fac[3]), 3), alpha=a, metal=round(min(metal, 0.9), 3), rough=round(max(rough, 0.12), 3)), im


def look(car, P, mats, goal=170_000):
    """The drawn car as groups of (material, wheel or body)."""
    glass = lambda m: bool(re.search(car.glass, mats[m][0])) or (getattr(mats[m][1], "alphaMode", None) == "BLEND")
    allp = np.concatenate([p["v"][np.unique(p["f"])] for p in P])
    g = Grid(allp.min(0), allp.max(0), 0.014)
    wall = np.zeros(g.shape, bool)
    for p in P:
        if not glass(p["m"]):
            g.paint(p["v"][p["f"]], wall)
    air = ndi.binary_dilation(outside(wall), np.ones((3, 3, 3)), 2)
    groups = {}
    for p in P:
        f, v = p["f"], p["v"]
        where = p["where"]
        t = v[f]
        q = np.concatenate([t, t.mean(1, keepdims=True), (t + np.roll(t, 1, axis=1)) / 2], 1)
        seen = air[tuple(np.moveaxis(g.index(q), -1, 0))].any(1)
        for i in np.unique(where[seen]):
            groups.setdefault((p["m"], int(i)), []).append((p, f[seen & (where == i)]))
    raw = []
    for (m, i), items in groups.items():
        V, F, n = [], [], 0
        for p, f in items:
            u, inv = np.unique(f, return_inverse=True)
            V.append(np.column_stack([p["v"], p["n"], p["uv"]])[u])
            F.append(inv.reshape(-1, 3) + n)
            n += len(u)
        V, F = np.concatenate(V).astype(np.float32), np.concatenate(F)
        key = np.round(V * np.array([5000] * 3 + [20] * 3 + [4000] * 2)).astype(np.int64)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        F = inv.ravel()[F]
        F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
        if len(F):
            raw.append(dict(m=m, wheel=i, V=V[first], F=F.astype(np.uint32)))
    before = sum(len(r["F"]) for r in raw)
    tmp = SRC / "tmp"
    tmp.mkdir(exist_ok=True)
    jobs, wheels = [], sum(len(r["F"]) for r in raw if r["wheel"] >= 0)
    for k, r in enumerate(raw):
        fl = tmp / f"{car.key}{k}.bin"
        fl.write_bytes(r["V"].tobytes() + r["F"].tobytes())
        share = min(1, 0.3 * goal / max(wheels, 1)) if r["wheel"] >= 0 else min(1, 0.7 * goal / max(before - wheels, 1))
        jobs.append(dict(file=str(fl), nv=len(r["V"]), ni=int(r["F"].size), keep=share, error=0.004))
    (tmp / f"{car.key}.json").write_text(json.dumps(jobs))
    subprocess.run(["node", str(ROOT / "tools" / "simplify.mjs"), str(tmp / f"{car.key}.json")], check=True)
    materials, ids, V, F, meta, nv, nf = [], {}, [], [], [], 0, 0
    order = sorted(range(len(raw)), key=lambda k: (glass(raw[k]["m"]), raw[k]["wheel"]))        # see-through parts are drawn last
    for k in order:
        r = raw[k]
        f = np.frombuffer(Path(jobs[k]["file"] + ".out").read_bytes(), np.uint32).reshape(-1, 3)
        if not len(f):
            continue
        u, inv = np.unique(f, return_inverse=True)
        if r["m"] not in ids:
            ids[r["m"]] = len(materials)
            d, im = picture(mats[r["m"]][1], 2048 if re.search("paint|deca", mats[r["m"]][0], re.I) else 512)
            materials.append((d, im))
        w = car.wheels[r["wheel"] % 4] if r["wheel"] >= 0 else None
        meta.append(dict(tag=(WR if w["back"] else WF) if w else BODY, material=f"m{ids[r['m']]}", start=nf * 3, count=int(f.size), side=float(w["side"]) if w else 0.0, **(dict(still=True) if r["wheel"] > 3 else {})))
        V.append(r["V"][u])
        F.append(inv.reshape(-1, 3) + nv)
        nv, nf = nv + len(u), nf + len(f)
    for fl in tmp.glob(f"{car.key}*"):
        fl.unlink()
    V, F = np.concatenate(V), np.concatenate(F).astype(np.uint32)
    return dict(v=V[:, :3].astype(float), n=V[:, 3:6].astype(float), uv=V[:, 6:8], f=F, meta=meta, materials=materials, before=sum(len(p["f"]) for p in P))


def prepare(car):
    P, mats = load(car)
    find_wheels(car, P, mats)
    sort_wheels(car, P, mats)
    lk = look(car, P, mats)
    tris = [p["v"][p["f"][p["solid"]]] for p in P]
    v, f, full, c = solid(car, tris)
    a, b = level(car, full, c)
    drop = lambda q: np.column_stack([q[:, 0], q[:, 1], q[:, 2] - a - b * q[:, 0]])       # floor reference plane at z = 0, level
    v = drop(v)
    wheel = np.zeros(len(lk["v"]), bool)
    for m in lk["meta"]:
        if m["tag"] in (WF, WR):
            wheel[np.unique(lk["f"].reshape(-1)[m["start"]:m["start"] + m["count"]])] = True
    lk["v"] = np.where(wheel[:, None], lk["v"], drop(lk["v"]))
    lk["wheel"] = wheel
    g = tags(car, v, f)
    # A wing with one thin element needs a full cell: at 0.42 the GT3's wing alone gave -1.3 to +0.6 m^2 depending only
    # on how it lined up with the grid, at 1.0 it gave 0.4 to 0.7.
    parts = [Part("skin", v, f[g == k], k, "paint", thin=k in (FWING, RWING), grow=0.42 if car.kind == "f1" else 1.0) for k in range(4) if (g == k).any()] + [tyre(w, car) for w in car.wheels]
    print(f"{car.key}: wheelbase {car.wheelbase:.2f} m, tyres {car.tyre_r:.3f} / {car.tyre_rr:.3f} m, floor as modelled {(a + b * car.wheelbase / 2) * 1e3:.0f} mm, rake {b * car.wheelbase * 1e3:.0f} mm, "
          f"length {np.ptp(lk['v'][:, 0]):.2f} width {np.ptp(lk['v'][:, 1]):.2f} height {lk['v'][:, 2].max() + a:.2f}; drawn {lk['before']:,} -> {len(lk['f']):,} triangles, {len(lk['v']):,} points; tunnel skin {len(f):,}", flush=True)
    (SRC / f"{car.key}.pkl").write_bytes(pickle.dumps(dict(car=car, look=lk, parts=parts, level=(a, b))))


def ready(key):
    p = SRC / f"{key}.pkl"
    return pickle.loads(p.read_bytes()) if p.exists() else None


if __name__ == "__main__":
    from geometry import imported          # so that the pickles name this module, not __main__
    for c in imported.CARS:
        if len(sys.argv) < 2 or c.key in sys.argv[1:]:
            imported.prepare(c)
