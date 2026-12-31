"""Virtual wind tunnel: put a car in the lattice, run it, measure it.

A car here is any list of closed parts with tags (geometry.f1car.Part). Half the car is simulated
with a symmetry plane at y = 0. The road moves at the freestream speed and the wheels rotate.

Ride heights are measured at the axles: hf at x = 0, hr at x = wheelbase. The body is moved and
pitched to them; the wheels stay on the ground.
"""

import time
from dataclasses import dataclass

import numpy as np

from geometry.f1car import WF, WR, Era, Part
from lbm.lattice import D3Q19
from lbm.sdf import MeshSDF
from lbm.solver import SOLID, Solver


@dataclass
class Tunnel:
    dx: float = 0.025            # m, cell size
    x_up: float = 3.2            # m ahead of the front axle
    length: float = 10.5
    half_width: float = 2.0
    height: float = 2.0
    u: float = 0.06              # lattice inflow speed (Mach 0.10)
    cs: float = 0.12             # Smagorinsky constant
    re_cell: float = 200.0      # inflow Reynolds number per cell: sets the molecular viscosity
    n_tags: int = 6
    wall_cf: float = 0.002       # wall model: turbulent skin friction Cf / 2 (0 = no-slip)

    @property
    def shape(self):
        return tuple(int(round(a / self.dx)) for a in (self.length, self.half_width, self.height))


def place_body(v, hf, hr, wb):
    out = np.array(v, float)
    out[:, 2] += hf + (hr - hf) * v[:, 0] / wb
    return out


def fill_crevices(phi):
    """Make solid any fluid cell squeezed between solids on two opposite sides, and any sealed pocket.

    A slot one cell wide cannot carry a resolved flow, only an instability. The road is not a solid
    here, so the gap under the car is never touched.
    """
    from scipy.ndimage import label
    phi = phi.copy()
    for _ in range(4):
        sol = np.pad(phi <= 0, 1)
        sol[:, 0] = sol[:, 1]                                             # symmetry plane
        c = sol[1:-1, 1:-1, 1:-1]
        pinched = (sol[:-2, 1:-1, 1:-1] & sol[2:, 1:-1, 1:-1]) | (sol[1:-1, :-2, 1:-1] & sol[1:-1, 2:, 1:-1]) | (sol[1:-1, 1:-1, :-2] & sol[1:-1, 1:-1, 2:])
        fill = pinched & ~c
        if not fill.any():
            break
        phi[fill] = -np.clip(phi[fill], 0.2, 1.0)
    lab, _ = label(phi > 0)
    sealed = (phi > 0) & (lab != lab[0, 0, -1])
    phi[sealed] = -np.clip(phi[sealed], 0.2, 1.0)
    return phi


class CarRun:
    def __init__(self, parts: list[Part], wheelbase: float, tyre_r: float, tn: Tunnel = Tunnel(), tyre_rr: float | None = None):
        self.tn, self.wb, self.R = tn, wheelbase, tyre_r                  # tyre_rr: rear tyre radius, if it differs
        self.parts = [p for p in parts if not p.visual]
        self.sdf = MeshSDF(tn.shape)
        self.s = Solver(D3Q19, tn.shape, tn.u, tn.u / tn.re_cell, cs=tn.cs, lo=["slip", "road"], hi=["slip", "slip"],
                        wall_u_lo=[0.0, tn.u], n_tags=tn.n_tags, sponge=int(1.2 / tn.dx), wall_cf=tn.wall_cf)
        for tag, xc, r in ((WF, 0.0, tyre_r), (WR, wheelbase, tyre_rr or tyre_r)):
            # rolling without slipping: surface speed U, moving downstream at the contact patch
            self.s.set_wall_motion(tag, omega=tn.u / (r / tn.dx), centre=((xc + tn.x_up) / tn.dx, r / tn.dx))
        pw, tw = self._voxelize([p for p in self.parts if p.tag in (WF, WR)], None)
        # Contact patch: the wedge between a round tyre and the road closes below one cell, where
        # nothing can be resolved. Fill the lowest cell wherever the tyre is right above it.
        pw[..., 0] = np.where(pw[..., 1] <= 0, np.minimum(pw[..., 0], pw[..., 1]), pw[..., 0])
        tw[..., 0] = np.where(pw[..., 1] <= 0, tw[..., 1], tw[..., 0])
        self.wheels = pw, tw

    def _voxelize(self, parts, h):
        dx = self.tn.dx
        T, tag, off = [], [], []
        for p in parts:
            v = p.v if h is None else place_body(p.v, *h, self.wb)
            t = v[p.f] + [self.tn.x_up, 0, 0]
            T.append(t / dx)
            tag.append(np.full(len(t), p.tag))
            # Thin wings and endplates are grown so that they are at least ~1 cell thick. Below that, where a trailing
            # edge falls on the grid can turn the circulation round and make a wing push the wrong way.
            off.append(np.full(len(t), p.grow if p.thin else 0.0))
        return self.sdf(np.concatenate(T), np.concatenate(tag), np.concatenate(off))

    def geometry(self, hf, hr):
        phi, tag = self._voxelize([p for p in self.parts if p.tag not in (WF, WR)], (hf, hr))
        pw, tw = self.wheels
        w = pw < phi
        return fill_crevices(np.where(w, pw, phi)), np.where(w, tw, tag)

    def set_heights(self, hf, hr):
        """Change the ride height. The flow is kept, so a sweep can continue from its neighbour."""
        self.h = (hf, hr)
        phi, tag = self.geometry(hf, hr)
        first = self.s.t == 0
        if first:
            self.s.set_body(phi, tag)
            self.s.reset_flow()
        else:
            self.s.flag_old.copy_from(self.s.flag)
            self.s.phi.from_numpy(phi)
            self.s.flag.from_numpy(np.where(phi <= 0, SOLID + tag, 0).astype(np.uint8))
            self.s.commit_motion()

    @property
    def steps_per_length(self):
        return self.wb / self.tn.dx / self.tn.u     # steps for the air to travel one wheelbase

    def coefficients(self, F, S=1.5):
        """Slab forces -> coefficients for the whole car, on reference area S (m^2)."""
        q = 0.5 * self.tn.u**2 * S / self.tn.dx**2 / 2     # /2: half car
        x = ((np.arange(self.tn.shape[0]) + 0.5) * self.tn.dx - self.tn.x_up) / self.wb
        down, drag = -F[..., 2] / q, F[..., 0] / q         # (tag, x)
        cz, czx = down.sum(), (down * x).sum()
        return dict(CzS=cz * S, CxS=drag.sum() * S, CzS_rear=czx * S, CzS_front=(cz - czx) * S,
                    CzS_tag=(down.sum(1) * S).tolist(), CzS_tag_rear=((down * x).sum(1) * S).tolist(), CxS_tag=(drag.sum(1) * S).tolist())

    def run(self, settle: float, average: float, every: int = 40, flow: bool = False):
        """settle and average in wheelbase lengths of air travel. Returns coefficients with error bars."""
        s, t0 = self.s, time.time()
        # A sudden start or change of shape sends a pressure pulse through the tunnel. Thicker air for
        # the first part of the settling time absorbs it; none of this is in the averages.
        for part, thick in ((0.12, 40.0), (0.12, 8.0), (0.76, 1.0)):
            s.set_nu(thick * self.tn.u / self.tn.re_cell)
            s.step(int(part * settle * self.steps_per_length))
        n = int(average * self.steps_per_length / every)
        if flow:
            s.reset_mean()
        F, lim = [], 0
        for _ in range(n):
            s.step(every)
            F.append(s.forces())
            lim += s.limited() / n
            if flow:
                s.accumulate()
        F = np.array(F)
        c = self.coefficients(F.mean(0))
        blocks = [self.coefficients(b.mean(0)) for b in np.array_split(F, 5)]
        for k in ("CzS", "CzS_front", "CzS_rear", "CxS"):
            c[k + "_err"] = float(np.std([b[k] for b in blocks], ddof=1) / 5**0.5)
        c.update(hf=self.h[0], hr=self.h[1], dx=self.tn.dx, limited=round(lim, 1), seconds=round(time.time() - t0, 1))
        c = {k: (float(v) if isinstance(v, np.floating) else v) for k, v in c.items()}
        if not np.isfinite(c["CzS"]):
            raise FloatingPointError("the flow blew up")
        self.slab = F.mean(0)
        return c


def era_run(e: Era, tn: Tunnel = Tunnel()) -> CarRun:
    from geometry.f1car import build
    return CarRun(build(e), e.wheelbase, e.tyre_r, tn)
