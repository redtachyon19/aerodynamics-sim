"""Parametric open-wheel cars, one per rules era. ILLUSTRATIVE shapes, not any real car.

The same closed meshes go to the wind tunnel and to the screen (parts marked visual=True are
drawn but left out of the tunnel because they are far thinner than a lattice cell).

Body frame: x = 0 at the front axle, downstream positive; y lateral; z = 0 at the floor's
reference plane. The tunnel and the app place the body at the wanted ride heights.
"""

from dataclasses import dataclass, field

import numpy as np

from geometry.primitives import loft, slab

TAGS = ["body", "floor", "front_wing", "rear_wing", "wheels_front", "wheels_rear"]
BODY, FLOOR, FWING, RWING, WF, WR = range(6)


@dataclass
class Part:
    name: str
    v: np.ndarray
    f: np.ndarray
    tag: int
    material: str          # paint, accent, carbon, tyre, rim, band, glass
    visual: bool = False
    sharp: bool = False    # flat-shaded edges
    thin: bool = False     # thinner than a tunnel cell: grown when voxelized
    grow: float = 0.42     # by how many cells, if thin


@dataclass
class Era:
    key: str
    label: str
    wheelbase: float
    width: float
    tyre_r: float
    tyre_wf: float
    tyre_wr: float
    floor: str                       # "flat", "venturi", "venturi_raised", "flat_big_diffuser"
    paint: str
    accent: str
    team: str
    fw_flaps: int = 3
    rw_wide: float = 1.0
    curved_rw: bool = False
    note: str = ""
    extra: dict = field(default_factory=dict)


ERAS = [
    Era("2021", "2021 flat floor", 3.70, 2.00, 0.335, 0.305, 0.405, "flat", "#c8102e", "#1b1b1f", "Red", 4, 1.05, False,
        "Stepped flat floor with a short diffuser behind the rear axle."),
    Era("2022", "2022 venturi floor", 3.60, 2.00, 0.360, 0.305, 0.405, "venturi", "#b5bcc4", "#00a19b", "Silver", 3, 1.0, True,
        "Full-length venturi tunnels: the ground-effect cars that porpoised."),
    Era("2023", "2023-25 raised floor", 3.60, 2.00, 0.360, 0.305, 0.405, "venturi_raised", "#17181c", "#00c2b2", "Black", 3, 1.0, True,
        "Same idea with the floor edge and tunnel throat lifted to calm the bouncing."),
    Era("2026", "2026 flat floor", 3.40, 1.90, 0.355, 0.280, 0.375, "flat_big_diffuser", "#d7141a", "#f4f4f2", "Red/white", 2, 0.95, False,
        "Mostly flat floor with a larger diffuser; shorter and narrower."),
]


def smooth(x, a, b):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def interp(x, table, col):
    """Shape-preserving cubic through table rows (x, ...)."""
    from scipy.interpolate import PchipInterpolator
    t = np.asarray(table, float)
    return PchipInterpolator(t[:, 0], t[:, col])(np.clip(x, t[0, 0], t[-1, 0]))


def ring(x, yc, hw, z0, z1, p, n=48):
    """Superellipse cross-section (exponent p: 2 = ellipse, larger = boxier)."""
    t = 2 * np.pi * np.arange(n) / n
    c, s = np.cos(t), np.sin(t)
    return np.stack([np.full(n, x), yc + hw * np.sign(c) * np.abs(c) ** (2 / p),
                     (z0 + z1) / 2 + (z1 - z0) / 2 * np.sign(s) * np.abs(s) ** (2 / p)], -1)


def tube(pts, r, n=10, squash=1.0):
    """Round (or flattened) tube along a polyline."""
    P = np.asarray(pts, float)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    up = np.array([0.0, 0.0, 1.0]) if abs(T[:, 2]).max() < 0.95 else np.array([1.0, 0, 0])
    A = np.cross(T, up)
    A /= np.linalg.norm(A, axis=1, keepdims=True)
    B = np.cross(A, T)
    t = 2 * np.pi * np.arange(n) / n
    r = np.broadcast_to(r, len(P))
    return loft([P[i] + r[i] * (np.cos(t)[:, None] * A[i] + squash * np.sin(t)[:, None] * B[i]) for i in range(len(P))])


def foil(chord, thick, camber, n=22):
    """Inverted-wing section (suction side down): closed loop of (x, z), leading edge at 0."""
    b = (1 - np.cos(np.linspace(0, np.pi, n))) / 2
    t = 5 * thick * (0.2969 * np.sqrt(b) - 0.126 * b - 0.3516 * b**2 + 0.2843 * b**3 - 0.1036 * b**4)
    m = -4 * camber * b * (1 - b)
    x = np.concatenate([b, b[-2:0:-1]])
    z = np.concatenate([m + t, (m - t)[-2:0:-1]])
    return np.stack([x * chord, z * chord], -1)


def wing(ys, le, chord, angle, thick=0.13, camber=0.09):
    """Spanwise loft. le(y) -> (x, z) of the leading edge; chord(y); angle(y) in degrees, trailing edge up."""
    rings = []
    for y in ys:
        s = foil(chord(y), thick, camber)
        a = np.radians(angle(y))
        x0, z0 = le(y)
        rings.append(np.stack([x0 + s[:, 0] * np.cos(a) - s[:, 1] * np.sin(a), np.full(len(s), y),
                               z0 + s[:, 0] * np.sin(a) + s[:, 1] * np.cos(a)], -1))
    return loft(rings)


def plate(outline, y, t, lean=None):
    """Thin plate from an (x, z) outline at lateral position y. lean(z) shifts it sideways."""
    o = np.asarray(outline, float)
    dy = np.zeros(len(o)) if lean is None else lean(o[:, 1])
    return loft([np.stack([o[:, 0], y + dy + s * t / 2, o[:, 1]], -1) for s in (-1, 1)])


def mirror(v, f):
    return v * [1, -1, 1], f[:, ::-1]


def floor_height(e: Era, x, y):
    """Underside height above the reference plane."""
    wb, end = e.wheelbase, e.wheelbase + 0.42
    ay = np.abs(y)
    if e.floor == "flat":
        z = 0.05 * smooth(ay, 0.24, 0.27)                                   # step planes beside the plank
        return z + 0.13 * np.clip((x - (wb + 0.02)) / 0.40, 0, 1) * smooth(-ay, -0.54, -0.50)
    if e.floor == "flat_big_diffuser":
        z = 0.03 * smooth(ay, 0.24, 0.27)
        return z + 0.20 * np.clip((x - (wb - 0.55)) / 0.97, 0, 1) ** 1.15 * smooth(-ay, -0.56, -0.50)
    raised = e.floor == "venturi_raised"
    throat, edge = (0.055, 0.045) if raised else (0.035, 0.020)
    xt = 0.50 * wb
    roof = throat + 0.17 * (1 - smooth(x, 0.62, xt)) + (0.29 - throat) * np.clip((x - xt) / (end - xt), 0, 1) ** 1.6
    outer = 0.72 - 0.20 * smooth(x, wb - 0.75, wb - 0.35)                   # tunnels squeeze between the rear tyres
    inside = smooth(ay, 0.14, 0.24) * (1 - smooth(ay, outer - 0.10, outer))
    return edge * smooth(ay, 0.14, 0.24) * (1 - inside) + roof * inside


def floor_part(e: Era):
    x0, x1 = FLOOR_X0, floor_end(e)
    m, n = 110, 71
    xs = np.linspace(x0, x1, m)
    hw = floor_half_width(e, xs)
    X, s = np.meshgrid(xs, np.linspace(-1, 1, n), indexing="ij")
    Y = s * hw[:, None]
    bottom = floor_height(e, X, Y)
    top = np.maximum(bottom + 0.032, 0.085)
    return slab(X, Y, bottom, top)


def build(e: Era) -> list[Part]:
    P: list[Part] = []
    wb, R = e.wheelbase, e.tyre_r
    hub = R - 0.045                                                         # wheel centre in the body frame at 45 mm ride height

    def add(name, vf, tag, mat, both=False, **kw):
        P.append(Part(name, *vf, tag, mat, **kw))
        if both:
            P.append(Part(name + "_l", *mirror(*vf), tag, mat, **kw))

    # ---- nose, monocoque, engine cover: x, half width, bottom, top, exponent
    tip = -0.98
    spine = [(tip, .07, .17, .25, 2.2), (-0.7, .105, .155, .315, 2.4), (-0.3, .15, .16, .42, 2.8), (0.2, .20, .14, .53, 3.0),
             (0.75, .245, .08, .60, 3.2), (1.15, .30, .06, .62, 3.2), (1.55, .31, .06, .60, 3.0), (2.0, .27, .06, .60, 2.6),
             (2.6, .20, .07, .55, 2.3), (wb - .3, .14, .09, .45, 2.2), (wb + .25, .085, .17, .34, 2.2), (wb + .52, .05, .23, .30, 2.0)]
    xs = np.linspace(tip, wb + .52, 90)
    xs = np.sort(np.append(xs, tip + 0.02))
    T = np.array(spine)
    add("tub", loft([ring(x, 0, *(interp(x, T, c) for c in (1, 2, 3, 4))) for x in xs]), BODY, "paint")

    # ---- airbox and engine cover ridge
    ridge = np.array([(1.72, .115, .50, .90, 2.6), (1.80, .125, .48, .935, 2.6), (2.1, .12, .45, .90, 2.3), (2.6, .085, .42, .78, 2.0),
                      (wb - .25, .045, .35, .60, 2.0), (wb + .2, .02, .28, .40, 2.0)])
    add("airbox", loft([ring(x, 0, *(interp(x, ridge, c) for c in (1, 2, 3, 4))) for x in np.linspace(1.72, wb + .2, 40)]), BODY, "paint")
    add("intake", loft([ring(x, 0, h, .72, .905, 2.4) for x, h in ((1.705, .075), (1.725, .08))]), BODY, "black", visual=True)

    # ---- sidepods
    ws = e.width / 2.0
    pod = np.array([(1.18, .50, .20, .20, .53, 4.0), (1.30, .49, .235, .17, .565, 4.0), (1.7, .47, .25, .10, .55, 3.4), (2.2, .40, .22, .07, .46, 3.0),
                    (2.7, .29, .16, .07, .34, 2.6), (wb - .28, .19, .10, .08, .24, 2.4)])
    add("sidepod", loft([ring(x, ws * interp(x, pod, 1), *(interp(x, pod, c) for c in (2, 3, 4, 5))) for x in np.linspace(1.18, wb - .28, 46)]),
        BODY, "paint", both=True)
    add("pod_inlet", loft([ring(x, ws * .515, .165, .335, .505, 5) for x in (1.165, 1.19)]), BODY, "black", both=True, visual=True)

    # ---- floor
    add("floor", floor_part(e), FLOOR, "carbon", sharp=True)

    # ---- front wing
    span = e.width / 2 - 0.03 if e.key != "2026" else e.width / 2 - 0.10
    ys = np.linspace(-span, span, 61)
    n_el = e.fw_flaps
    # Inboard of the wheels the flaps are flattened, so that clean air reaches the floor inlets.
    for k in range(n_el):
        c = 0.30 if k == 0 else 0.165
        x0 = -1.12 + (0.0 if k == 0 else 0.245 + 0.125 * (k - 1))
        z0 = 0.075 + (0.0 if k == 0 else 0.028 + 0.050 * (k - 1))

        def le(y, x0=x0, z0=z0):
            a = abs(y) / span
            return x0 + 0.16 * a**1.6, z0 + 0.055 * (1 - smooth(a, 0.10, 0.45)) + (0.012 * a)
        fade = (lambda y, k=k: 1 - 0.30 * smooth(abs(y) / span, 0.55, 1.0)) if k else (lambda y: 1.0)
        add(f"fw_{k}", wing(ys, le, lambda y, c=c: c * fade(y), lambda y, k=k: 3 + 12 * k * fade(y) * (0.35 + 0.65 * smooth(abs(y) / span, 0.45, 0.75))), FWING,
            "paint" if k == 0 else ("accent" if k == n_el - 1 else "carbon"), thin=True)
    add("fw_endplate", plate([(-1.0, .035), (-.52, .035), (-.46, .10), (-.50, .27), (-.72, .25), (-1.02, .10)], span, .014), FWING, "paint",
        both=True, sharp=True, thin=True)

    # ---- rear wing
    rs = 0.52 * e.rw_wide
    xr, zr = wb + 0.36, 0.80 if e.key != "2021" else 0.78
    ys = np.linspace(-rs, rs, 41)
    drop = (lambda y: 0.05 * smooth(abs(y) / rs, 0.72, 1.0)) if e.curved_rw else (lambda y: 0.0)
    add("rw_main", wing(ys, lambda y: (xr, zr - drop(y)), lambda y: .25, lambda y: 10, camber=.11), RWING, "carbon", thin=True)
    add("rw_flap", wing(ys, lambda y: (xr + .215, zr + .062 - drop(y)), lambda y: .13, lambda y: 38, camber=.08), RWING, "accent", thin=True)
    if e.key in ("2022", "2023"):
        for k in range(2):
            add(f"beam_{k}", wing(np.linspace(-.46, .46, 21), lambda y, k=k: (wb + .33 + .10 * k, .36 + .05 * k), lambda y: .13, lambda y, k=k: 14 + 14 * k),
                RWING, "carbon", thin=True)
    lo = .30 if e.key != "2021" else .42
    pts = [(xr - .06, zr + .17), (xr + .36, zr + .17), (xr + .38, zr - .08), (xr + .22, lo), (xr + .02, lo), (xr + .05, zr - .16)]
    lean = (lambda z: -0.06 * (1 - smooth(z, lo, zr - .05))) if e.curved_rw else None
    add("rw_endplate", plate(pts, rs, .016, lean), RWING, "paint", both=True, sharp=True, thin=True)
    add("rw_pylon", loft([np.stack([xr - .10 * (1 - t) + .10 * t + .05 * np.array([-1, 0, 1, 0]), .010 * np.array([0, 1, 0, -1]),
                          np.full(4, .32 + (zr - .32) * t)], -1) for t in np.linspace(0, 1, 6)]), RWING, "carbon", visual=True)

    # ---- halo, helmet, mirrors, camera (drawn, not simulated)
    a = np.linspace(-1, 1, 31)
    halo = np.stack([1.72 - .74 * (1 - np.abs(a) ** 2.4), .25 * np.sin(a * np.pi / 2), .66 + .13 * (1 - np.abs(a) ** 2.2)], -1)
    add("halo", tube(halo, .026), BODY, "carbon", visual=True)
    add("halo_post", tube([(.80, 0, .56), (.92, 0, .69), (.985, 0, .785)], .017), BODY, "carbon", visual=True)
    q = 2 * np.pi * np.arange(32) / 32
    add("cockpit", loft([np.stack([1.33 + r * .36 * np.cos(q), r * .185 * np.sin(q), np.full(32, h)], -1)
                         for r, h in ((1.0, .60), (1.0, .636), (.9, .640))]), BODY, "black", visual=True)
    t = np.linspace(0.02, np.pi - .02, 16)
    q = 2 * np.pi * np.arange(24) / 24
    add("helmet", loft([np.stack([1.40 + .125 * np.sin(u) * np.cos(q), .115 * np.sin(u) * np.sin(q), .715 - .125 * np.cos(u) * np.ones(24)], -1) for u in t]),
        BODY, "accent", visual=True)
    add("visor", loft([np.stack([1.392 + .13 * np.sin(u) * np.cos(w), .119 * np.sin(u) * np.sin(w), .715 - .125 * np.cos(u) * np.ones(24)], -1)
                       for u in np.linspace(1.35, 1.85, 5) for w in [np.pi + np.concatenate([np.linspace(-1.1, 1.1, 12), np.linspace(1.1, -1.1, 12) * .98])]]),
        BODY, "black", visual=True)
    add("mirror", loft([ring(x, .46, .07 * s, .60 - .03 * s, .60 + .03 * s, 3) for x, s in ((1.02, .5), (1.05, 1), (1.09, .95))]), BODY, "accent", both=True, visual=True)
    add("mirror_stay", tube([(1.06, .28, .50), (1.06, .44, .585)], .008), BODY, "carbon", both=True, visual=True)
    add("tcam", loft([ring(x, 0, w, .945, .985, 2.5) for x, w in ((1.80, .03), (1.84, .11), (1.92, .11), (1.96, .06))]), BODY, "band", visual=True)

    # ---- suspension arms (drawn, not simulated)
    for name, xc, w, inner, tyre_w, zin in (("f", 0.0, 1, .17, e.tyre_wf, .30), ("r", wb, 1, .13, e.tyre_wr, .22)):
        yo = e.width / 2 - tyre_w + .02
        for dz, dx in ((.10, .30), (.10, -.26), (-.09, .32), (-.09, -.28)):
            add(f"arm_{name}{dz}{dx}", tube([(xc + dx, inner, zin + dz * .9), (xc, yo, hub + dz)], .013, squash=.45), BODY, "carbon", both=True, visual=True)

    # ---- wheels: centred on the axle, z measured from the ground (they do not move with the body)
    for name, xc, w, tag in (("wheel_f", 0.0, e.tyre_wf, WF), ("wheel_r", wb, e.tyre_wr, WR)):
        yc = e.width / 2 - w / 2
        th = 2 * np.pi * np.arange(64) / 64

        def lathe(profile):
            return loft([np.stack([xc + r * np.cos(th), np.full(64, yc + y), R + r * np.sin(th)], -1) for y, r in profile])
        h, b = w / 2, .035
        add(name, lathe([(-h, R * .66), (-h, R * .90), (-h + b * .4, R - b * .35), (-h + b, R), (h - b, R), (h - b * .4, R - b * .35), (h, R * .90), (h, R * .66)]),
            tag, "tyre", both=True)
        add(name + "_band", lathe([(h + .001, R * .80), (h + .003, R * .80), (h + .003, R * .87), (h + .001, R * .87)]), tag, "band", both=True, visual=True)
        add(name + "_rim", lathe([(h - .02, R * .64), (h + .002, R * .64), (h + .004, R * .56), (h - .012, R * .15), (h - .012, .01)]), tag, "rim", both=True, visual=True)
        for k in range(10):
            g = 2 * np.pi * k / 10
            add(f"{name}_spoke{k}", tube([(xc + R * .10 * np.cos(g), yc + h - .008, R + R * .10 * np.sin(g)),
                                         (xc + R * .60 * np.cos(g), yc + h + .003, R + R * .60 * np.sin(g))], .011, 6), tag, "black", both=True, visual=True)
    # Bodywork must not hang into the floor tunnels: lift anything below the tunnel roof up into the floor.
    x0, x1 = FLOOR_X0, floor_end(e)
    for p in P:
        if p.tag == BODY and not p.visual:
            x, y, z = p.v.T
            inside = (x > x0 - 0.02) & (x < x1 + 0.02) & (np.abs(y) < floor_half_width(e, x) + 0.01)
            p.v = np.column_stack([x, y, np.where(inside, np.maximum(z, floor_height(e, x, y) + 0.022), z)])
    return P


FLOOR_X0 = 0.62


def floor_end(e: Era):
    return e.wheelbase + 0.42


def floor_half_width(e: Era, x):
    wb = e.wheelbase
    return (0.44 + 0.34 * smooth(x, FLOOR_X0 - 0.02, FLOOR_X0 + 0.38) - 0.25 * smooth(x, wb - 0.72, wb - 0.38)) * e.width / 2.0


def is_wheel(p: Part) -> bool:
    return p.tag in (WF, WR)
