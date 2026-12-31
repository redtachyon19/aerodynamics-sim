"""Generic GPU lattice Boltzmann solver (2D and 3D). Knows nothing about cars.

Scheme
  * Two-lattice pull streaming, float32, populations stored as f_i - w_i.
  * Collision: recursive regularized BGK ("rr3", Malaspinas 2015). The non-equilibrium part is
    rebuilt from its second-order moment, plus the third-order terms that follow from it. "bgk",
    "trt" and "rlb" (second order only) are kept for comparison: validation/stability.py.
  * Turbulence: Smagorinsky LES, eddy viscosity from the local non-equilibrium stress.
  * Bodies: a signed-distance field phi (cells, > 0 in the fluid) plus an integer tag per solid
    cell. The wall sits where phi crosses zero, and Bouzidi interpolated bounce-back uses that
    sub-cell position. Each tag has its own wall velocity (translation + in-plane rotation).
  * Force: momentum exchange over boundary links, per tag, per x-slab. Populations are
    deviations from rest, so forces are relative to ambient pressure.

Axes: 0 = streamwise. Face conditions for the other axes: "periodic", "slip" or "wall" (a wall
may move along x). Inflow and outflow are equilibrium planes: (rho = 1, u = U) at the inlet and
(rho = 1, u from the neighbouring cell) at the outlet.

Cell i has its centre at i + 0.5 cells from the domain corner. All quantities are in lattice units.
"""

import numpy as np
import taichi as ti

from lbm.lattice import Lattice

SOLID = 10        # flag = SOLID + tag for solid cells
V_SOFT, V_CAP = 2.2, 4.0   # speed limiter, in inflow speeds (see collide)
BULK, NEAR = 0, 1  # fluid cells: all neighbours fluid and interior / anything else


def init(arch=None, **kw):
    ti.init(arch=arch or ti.gpu, default_fp=ti.f32, default_ip=ti.i32, offline_cache=True,
            log_level=ti.ERROR, **kw)


@ti.data_oriented
class Solver:
    def __init__(self, lat: Lattice, shape, u_in: float, nu: float, cs: float = 0.0,
                 lo=None, hi=None, wall_u_lo=None, n_tags: int = 1, sponge: int = 0,
                 collision: str = "rr3",
                 wall_cf: float = 0.0):
        """lo/hi: face condition for axes 1..D-1 at the low and high side.
        wall_u_lo: x-velocity of a "wall" (no-slip) or "road" (wall-modelled friction, for turbulent flow)
        on the low side of each of those axes.
        cs: Smagorinsky constant (0 = laminar/DNS). sponge: cells of raised viscosity at the outlet.
        wall_cf: 0 = no-slip bodies. > 0 = wall model for turbulent boundary layers thinner than a cell:
        the wall takes tangential stress wall_cf * rho * u^2 (wall_cf = Cf / 2) instead of the far larger
        stress that a no-slip wall exerts on an under-resolved flow."""
        self.lat, self.shape, self.D, self.Q = lat, tuple(shape), lat.D, lat.Q
        assert len(self.shape) == self.D
        n_side = self.D - 1
        self.lo = ["slip"] * n_side if lo is None else list(lo)
        self.hi = ["slip"] * n_side if hi is None else list(hi)
        # "road": a mirror (like "slip") plus turbulent friction towards wall_u_lo. See arrive().
        self.road = [x == "road" for x in self.lo]
        self.lo = ["slip" if x == "road" else x for x in self.lo]
        self.wall_u_lo = [0.0] * n_side if wall_u_lo is None else list(wall_u_lo)
        self.u_in, self.nu, self.cs, self.sponge = float(u_in), float(nu), float(cs), sponge
        self.n_tags = n_tags
        assert collision in ("bgk", "trt", "rlb", "rr3")
        self.collision, self.wall_cf = collision, float(wall_cf)
        self.road_cf = float(wall_cf) if wall_cf > 0 else 0.002
        self.opp = [int(x) for x in lat.opposite]
        mir = [lat.mirror(a) for a in range(self.D)]
        # mir[combo][q]: velocity index after reflecting every axis whose bit is set in combo
        self.mir = []
        for combo in range(2 ** self.D):
            ids = np.arange(self.Q)
            for a in range(self.D):
                if (combo >> a) & 1:
                    ids = mir[a][ids]
            self.mir.append([int(x) for x in ids])
        # possible[combo][q]: can velocity q arrive after reflecting off exactly these faces?
        self.possible = [[all(not (combo >> a) & 1 or (a > 0 and lat.c[q, a] != 0 and
                                                       (self.lo if lat.c[q, a] > 0 else self.hi)[a - 1] == "slip")
                              for a in range(self.D)) for q in range(self.Q)] for combo in range(2 ** self.D)]
        self.w = [float(x) for x in lat.w]
        # speed the limiter is relative to; no limit if nothing drives the flow
        self.v_ref = float(max([abs(u_in)] + [abs(x) for x in (wall_u_lo or [])]) or 1.0)

        # h3[b] = Hermite basis functions / norm: H_aab in 2D, (H_aab + H_ccb, H_aab - H_ccb) in 3D
        c = lat.c.astype(float)
        self.h3 = []
        for b in range(self.D):
            H = [(c[:, a % self.D] ** 2 - 1 / 3) * c[:, b] for a in range(b + 1, b + self.D)]
            basis = H if self.D == 2 else [H[0] + H[1], H[0] - H[1]]
            self.h3.append([[float(x) for x in h / (lat.w * h * h).sum()] for h in basis])

        idx = ti.ij if self.D == 2 else ti.ijk
        # Several SNode trees: a single tree above 4 GB is silently mis-addressed on Metal (PLAN.md 1).
        self.fa = [ti.field(ti.f32) for _ in range(self.Q)]
        self.fb = [ti.field(ti.f32) for _ in range(self.Q)]
        for flds in (self.fa, self.fb):
            for s in range(0, self.Q, 5):
                b = ti.FieldsBuilder()
                for x in flds[s:s + 5]:
                    b.dense(idx, self.shape).place(x)
                b.finalize()
        self.nu_f = ti.field(ti.f32, shape=())
        self.nu_f[None] = self.nu
        self.fixed_walls = ti.field(ti.f32, shape=())   # 1: bodies keep their shape; 0: they push air (heaving)
        self.fixed_walls[None] = 1.0
        self.phi = ti.field(ti.f32, shape=self.shape)
        self.flag = ti.field(ti.u8, shape=self.shape)
        self.flag_old = ti.field(ti.u8, shape=self.shape)
        self.mean = ti.Vector.field(self.D + 1, ti.f32, shape=self.shape)  # sum of (rho - 1, u)
        self.n_mean = 0
        self.wall_v = ti.Vector.field(self.D, ti.f32, shape=n_tags)
        self.wall_om = ti.field(ti.f32, shape=n_tags)               # rotation rate in the (0, D-1) plane
        self.wall_c = ti.Vector.field(2, ti.f32, shape=n_tags)      # its centre (x, last axis)
        self.fslab = ti.field(ti.f32, shape=(n_tags, self.shape[0], self.D))
        self.t = 0
        self.phi.fill(1e3)
        self.classify()
        self.reset_flow()

    # ------------------------------------------------------------------ setup
    def set_body(self, phi: np.ndarray, tag: np.ndarray | None = None):
        self.phi.from_numpy(phi.astype(np.float32))
        t = np.zeros(self.shape, np.uint8) if tag is None else tag.astype(np.uint8)
        self.flag.from_numpy(np.where(phi <= 0, SOLID + t, 0).astype(np.uint8))
        self.classify()

    def set_nu(self, nu: float):
        self.nu = nu
        self.nu_f[None] = nu

    def set_wall_motion(self, tag: int, v=None, omega: float = 0.0, centre=(0.0, 0.0)):
        """Wall velocity of a tag: v + omega * (-(z - zc), x - xc) in the (x, last-axis) plane."""
        self.wall_v[tag] = [0.0] * self.D if v is None else list(v)
        self.wall_om[tag] = omega
        self.wall_c[tag] = list(centre)

    @ti.kernel
    def classify(self):
        """Mark each fluid cell BULK or NEAR (touching a solid or a domain face)."""
        for I in ti.grouped(self.flag):
            if self.flag[I] < SOLID:
                near = 0
                for q in ti.static(range(1, self.Q)):
                    J = I + ti.Vector([int(x) for x in self.lat.c[q]])
                    inside = 1
                    for a in ti.static(range(self.D)):
                        if J[a] < 0 or J[a] >= self.shape[a]:
                            inside = 0
                    if inside == 0:
                        near = 1
                    elif self.flag[J] >= SOLID:
                        near = 1
                self.flag[I] = ti.cast(near, ti.u8)

    @ti.kernel
    def reset_flow(self):
        for I in ti.grouped(self.flag):
            u = ti.Vector.zero(ti.f32, self.D)
            if self.flag[I] < SOLID:
                u[0] = self.u_in
            for q in ti.static(range(self.Q)):
                e = self.feq(q, 0.0, u)
                self.fa[q][I] = e
                self.fb[q][I] = e

    # ------------------------------------------------------------------ local physics
    @ti.func
    def feq(self, q: ti.template(), drho, u):
        """Equilibrium minus weight, with rho = 1 + drho (written to avoid cancelling the 1)."""
        cu = 0.0
        for a in ti.static(range(self.D)):
            cu += float(self.lat.c[q, a]) * u[a]
        return self.w[q] * (drho + (1.0 + drho) * (3.0 * cu + 4.5 * cu * cu - 1.5 * u.dot(u)))

    @ti.func
    def moments(self, f):
        drho = 0.0
        m = ti.Vector.zero(ti.f32, self.D)
        for q in ti.static(range(self.Q)):
            drho += f[q]
            for a in ti.static(range(self.D)):
                if ti.static(self.lat.c[q, a] != 0):
                    m[a] += float(self.lat.c[q, a]) * f[q]
        return drho, m / (1.0 + drho)

    @ti.func
    def state(self, src: ti.template(), I):
        f = ti.Vector.zero(ti.f32, self.Q)
        for q in ti.static(range(self.Q)):
            f[q] = src[q][I]
        drho, u = self.moments(f)
        return 1.0 + drho, u

    @ti.func
    def moving_wall(self, q: ti.template(), rho, u, uw):
        """What bounce-back must add when the wall moves at uw; u is the fluid velocity beside it.

        6 w rho c.uw is the textbook term. The rest makes the reflection Galilean invariant: seen
        from the wall, reflection reverses the relative velocity u - uw, so the equilibrium's cross
        term between uw and u - uw must change sign as well. It vanishes as the grid is refined
        (u -> uw at the wall), but without it a road moving with the air amplifies noise and the
        solution blows up at low viscosity (validation/stability.py).
        """
        cw, cr = 0.0, 0.0
        r = u - uw
        for a in ti.static(range(self.D)):
            cw += float(self.lat.c[q, a]) * uw[a]
            cr += float(self.lat.c[q, a]) * r[a]
        return self.w[q] * rho * (6.0 * cw - 2.0 * (9.0 * cw * cr - 3.0 * uw.dot(r)))

    @ti.func
    def wall_velocity(self, tag, x):
        r = ti.Vector([x[0], x[self.D - 1]]) - self.wall_c[tag]
        v = self.wall_v[tag]
        v[0] += -self.wall_om[tag] * r[1]
        v[self.D - 1] += self.wall_om[tag] * r[0]
        return v

    @ti.func
    def slip(self, I, u, uw):
        """Wall velocity that makes bounce-back exert the stress of a thin turbulent boundary layer.

        Bounce-back from a wall moving at u_s takes tangential momentum of about rho (u - u_s) / 3 per
        cell face and step. Setting that equal to wall_cf rho |u - u_w|^2 gives u_s. At Mach 0.1 and
        Cf / 2 = 0.002 the result is within 0.1% of free slip: friction is almost negligible, and what
        remains is pressure drag and lift. Separation from smooth curves is therefore delayed.
        """
        n = ti.Vector.zero(ti.f32, self.D)
        for a in ti.static(range(self.D)):
            e = ti.Vector.zero(ti.i32, self.D)
            e[a] = 1
            A, B = I + e, I - e
            A[a] = ti.min(A[a], self.shape[a] - 1)
            B[a] = ti.max(B[a], 0)
            n[a] = ti.math.clamp(self.phi[A], -3.0, 3.0) - ti.math.clamp(self.phi[B], -3.0, 3.0)
        n = n / (n.norm() + 1e-9)
        r = u - uw
        t = r - r.dot(n) * n
        return uw + t * ti.max(0.0, 1.0 - 3.0 * self.wall_cf * t.norm())

    @ti.func
    def bounce(self, src: ti.template(), q: ti.template(), I, S, rho, u):
        """Population q arriving at fluid cell I from solid cell S = I - c_q (Bouzidi et al. 2001)."""
        c = ti.Vector([int(x) for x in self.lat.c[q]])
        p0 = self.phi[I]
        d = ti.math.clamp(p0 / (p0 - self.phi[S] + 1e-9), 0.02, 1.0)   # wall distance, in links
        x = ti.cast(I, ti.f32) + 0.5 - d * ti.cast(c, ti.f32)
        uw = self.wall_velocity(ti.cast(self.flag[S], ti.i32) - SOLID, x)
        if ti.static(self.wall_cf > 0):
            uw = self.slip(I, u, uw)
        mw = self.moving_wall(q, rho, u, uw)
        out = src[self.opp[q]][I]
        r = out + mw                                  # halfway fallback
        B = I + c
        ok = 1
        for a in ti.static(range(self.D)):
            if B[a] < 0 or B[a] >= self.shape[a]:
                ok = 0
        if d >= 0.5:
            r = (out + (2.0 * d - 1.0) * src[q][I] + mw) / (2.0 * d)
        elif ok == 1:
            if self.flag[B] < SOLID:
                r = 2.0 * d * out + (1.0 - 2.0 * d) * src[self.opp[q]][B] + mw
        return r

    @ti.func
    def arrive(self, src: ti.template(), q: ti.template(), I, rho, u):
        """(population q arriving at a NEAR cell I, tag + 1 of the body it bounced off or 0)."""
        S = I - ti.Vector([int(x) for x in self.lat.c[q]])
        # Slip faces reflect: the source is the mirrored population of the mirrored cell.
        m = ti.Vector.zero(ti.i32, self.D)     # which axes were mirrored
        wall = 0
        uw = 0.0
        # Only faces that this velocity can actually cross are compiled in.
        for a in ti.static(range(1, self.D)):
            n = self.shape[a]
            if ti.static(self.lat.c[q, a] > 0):
                if S[a] < 0:
                    if ti.static(self.lo[a - 1] == "periodic"):
                        S[a] += n
                    elif ti.static(self.lo[a - 1] == "slip"):
                        S[a] = 0
                        m[a] = 1
                    else:
                        wall = 1
                        uw = self.wall_u_lo[a - 1]
            elif ti.static(self.lat.c[q, a] < 0):
                if S[a] >= n:
                    if ti.static(self.hi[a - 1] == "periodic"):
                        S[a] -= n
                    elif ti.static(self.hi[a - 1] == "slip"):
                        S[a] = n - 1
                        m[a] = 1
                    else:
                        wall = 1
        r = 0.0
        hit = 0
        if wall == 1:
            vw = ti.Vector.zero(ti.f32, self.D)
            vw[0] = uw
            r = src[self.opp[q]][I] + self.moving_wall(q, rho, u, vw)
        elif self.flag[S] >= SOLID:
            if m.sum() == 0:
                r = self.bounce(src, q, I, S, rho, u)
            else:
                r = src[self.opp[q]][I]   # body touching a symmetry plane: plain halfway
            hit = ti.cast(self.flag[S], ti.i32) - SOLID + 1
        else:
            for combo in ti.static(range(2 ** self.D)):
                if ti.static(self.possible[combo][q]):
                    same = 1
                    for a in ti.static(range(self.D)):
                        if m[a] != ((combo >> a) & 1):
                            same = 0
                    if same == 1:
                        r = src[self.mir[combo][q]][S]
            # Road: bounce-back from a wall moving with the air amplifies noise at low viscosity, so the
            # road is a mirror, and the friction wall_cf rho |u - u_road|^2 is added to the reflected
            # diagonals (weights 1/36, two per direction: 18 w sums to one).
            for a in ti.static(range(1, self.D)):
                if ti.static(self.road[a - 1] and self.lat.c[q, a] > 0):
                    if m[a] == 1:
                        v = u
                        v[0] -= self.wall_u_lo[a - 1]
                        v[a] = 0.0
                        cv = 0.0
                        for b in ti.static(range(self.D)):
                            cv += float(self.lat.c[q, b]) * v[b]
                        r -= 18.0 * self.w[q] * rho * self.road_cf * v.norm() * cv
        return r, hit

    @ti.func
    def third(self, q: ti.template(), rho, u, P, k):
        """Third-order Hermite terms of the recursive regularized model (Malaspinas 2015).

        a3_eq = rho u_a u_a u_b; a3_neq follows from the second-order part by recursion:
        2 u_a P_ab + u_b P_aa. On D3Q19 only the sums H_aab + H_bcc and differences H_aab - H_bcc
        (a, b, c distinct) are orthogonal, with their own norms; D2Q9 has the plain H_aab.
        """
        r = 0.0
        for b in ti.static(range(self.D)):
            if ti.static(self.D == 2):
                t = self.a3(1 - b, b, rho, u, P, k)
                r += self.h3[b][0][q] * t
            else:
                t0 = self.a3((b + 1) % 3, b, rho, u, P, k)
                t1 = self.a3((b + 2) % 3, b, rho, u, P, k)
                r += self.h3[b][0][q] * (t0 + t1) + self.h3[b][1][q] * (t0 - t1)
        return self.w[q] * r

    @ti.func
    def a3(self, a: ti.template(), b: ti.template(), rho, u, P, k):
        pab = 0.0
        if ti.static(a < b):
            pab = P[a, b]
        else:
            pab = P[b, a]
        return rho * u[a] * u[a] * u[b] + k * (2.0 * u[a] * pab + u[b] * P[a, a])

    @ti.func
    def collide(self, f, x0):
        drho, u = self.moments(f)
        P = ti.Matrix.zero(ti.f32, self.D, self.D)
        for q in ti.static(range(self.Q)):
            ne = f[q] - self.feq(q, drho, u)
            for a in ti.static(range(self.D)):
                for b in ti.static(range(a, self.D)):
                    if ti.static(self.lat.c[q, a] * self.lat.c[q, b] != 0):
                        P[a, b] += float(self.lat.c[q, a] * self.lat.c[q, b]) * ne
        nu = self.nu_f[None]
        if ti.static(self.sponge > 0):
            s = ti.max(0.0, (x0 - (self.shape[0] - self.sponge)) / float(self.sponge))
            nu += 0.1 * s * s
        # Limiter: extra viscosity where the air is faster than V_SOFT inflow speeds, and a hard cap at
        # V_CAP. It exists for under-resolved gaps; `limited()` counts the cells it acts on.
        sp = u.norm() / self.v_ref
        nu += 0.15 * ti.math.clamp(sp - V_SOFT, 0.0, 1.0)
        if sp > V_CAP:
            u *= V_CAP / sp
        tau = 3.0 * nu + 0.5
        if ti.static(self.cs > 0):
            nrm = 0.0
            for a in ti.static(range(self.D)):
                nrm += P[a, a] ** 2
                for b in ti.static(range(a + 1, self.D)):
                    nrm += 2.0 * P[a, b] ** 2
            # tau_eff from |S| = |P| / (2 rho cs^2 tau) (Hou et al. 1996)
            tau = 0.5 * (tau + ti.sqrt(tau * tau + 18.0 * ti.sqrt(2.0) * self.cs ** 2 * ti.sqrt(nrm) / (1.0 + drho)))
        k = 1.0 - 1.0 / tau
        g = ti.Vector.zero(ti.f32, self.Q)
        if ti.static(self.collision == "bgk"):
            for q in ti.static(range(self.Q)):
                e = self.feq(q, drho, u)
                g[q] = e + k * (f[q] - e)
        elif ti.static(self.collision == "trt"):
            # two relaxation times: even moments with tau (viscosity), odd ones from Lambda = 3/16,
            # which also puts halfway bounce-back walls exactly halfway
            km = 1.0 - 1.0 / (0.5 + 0.1875 / (tau - 0.5))
            for q in ti.static(range(self.Q)):
                e, eo = self.feq(q, drho, u), self.feq(self.opp[q], drho, u)
                ne, no = f[q] - e, f[self.opp[q]] - eo
                g[q] = e + 0.5 * k * (ne + no) + 0.5 * km * (ne - no)
        else:
            tr = 0.0
            for a in ti.static(range(self.D)):
                tr += P[a, a]
            for q in ti.static(range(self.Q)):
                h = -tr / 3.0
                for a in ti.static(range(self.D)):
                    for b in ti.static(range(a, self.D)):
                        if ti.static(self.lat.c[q, a] * self.lat.c[q, b] != 0):
                            h += (1.0 if a == b else 2.0) * float(self.lat.c[q, a] * self.lat.c[q, b]) * P[a, b]
                g[q] = self.feq(q, drho, u) + k * 4.5 * self.w[q] * h
                if ti.static(self.collision == "rr3"):
                    g[q] += self.third(q, 1.0 + drho, u, P, k)
        return g

    # ------------------------------------------------------------------ time step
    @ti.kernel
    def _step(self, src: ti.template(), dst: ti.template()):
        for I in ti.grouped(self.flag):
            fl = self.flag[I]
            if fl < SOLID and I[0] > 0 and I[0] < self.shape[0] - 1:
                f = ti.Vector.zero(ti.f32, self.Q)
                if fl == BULK:
                    for q in ti.static(range(self.Q)):
                        f[q] = src[q][I - ti.Vector([int(x) for x in self.lat.c[q]])]
                else:
                    f[0] = src[0][I]
                    rho, u = self.state(src, I)
                    leak = 0.0
                    for q in ti.static(range(1, self.Q)):
                        r, hit = self.arrive(src, q, I, rho, u)
                        f[q] = r
                        if hit > 0:
                            leak += r - src[self.opp[q]][I]
                    # A wall whose shape is fixed lets no net mass through. Interpolation and spinning
                    # staircase walls each create a little; give it back to the rest population.
                    f[0] -= leak * self.fixed_walls[None]
                g = self.collide(f, I[0])
                for q in ti.static(range(self.Q)):
                    dst[q][I] = g[q]

    @ti.kernel
    def _ends(self, dst: ti.template(), u_in: ti.f32):
        nx = self.shape[0]
        for J in ti.grouped(ti.ndrange(*self.shape[1:])):
            A, B = self._at(0, J), self._at(nx - 1, J)
            f = ti.Vector.zero(ti.f32, self.Q)
            for q in ti.static(range(self.Q)):
                f[q] = dst[q][self._at(nx - 2, J)]
            _, u = self.moments(f)
            ui = ti.Vector.zero(ti.f32, self.D)
            ui[0] = u_in
            for q in ti.static(range(self.Q)):
                dst[q][A] = self.feq(q, 0.0, ui)
                dst[q][B] = self.feq(q, 0.0, u)

    @ti.func
    def _at(self, i, J):
        r = ti.Vector.zero(ti.i32, self.D)
        r[0] = i
        for a in ti.static(range(1, self.D)):
            r[a] = J[a - 1]
        return r

    def step(self, n: int = 1):
        """Advance n steps (rounded up to even so that the current state is always in fa)."""
        for _ in range((n + 1) // 2):
            self._pair()
            self.t += 2

    def _pair(self):
        self._step_ab()
        self._step_ba()

    def _step_ab(self):
        self._step(_Pops.of(self, "a"), _Pops.of(self, "b"))
        self._ends(_Pops.of(self, "b"), self.u_in)

    def _step_ba(self):
        self._step(_Pops.of(self, "b"), _Pops.of(self, "a"))
        self._ends(_Pops.of(self, "a"), self.u_in)

    # ------------------------------------------------------------------ measurement
    @ti.kernel
    def _measure(self, src: ti.template()):
        for I in ti.grouped(self.fslab):
            self.fslab[I] = 0.0
        for I in ti.grouped(self.flag):
            if self.flag[I] == NEAR and I[0] > 0 and I[0] < self.shape[0] - 1:
                rho, u = self.state(src, I)
                for q in ti.static(range(1, self.Q)):
                    r, hit = self.arrive(src, q, I, rho, u)
                    if hit > 0:
                        s = r + src[self.opp[q]][I]   # momentum given to the wall, along -c_q
                        for a in ti.static(range(self.D)):
                            if ti.static(self.lat.c[q, a] != 0):
                                self.fslab[hit - 1, I[0], a] += -float(self.lat.c[q, a]) * s

    def forces(self) -> np.ndarray:
        """(n_tags, nx, D) force on each body tag from each x-slab, lattice units.

        Averaged over the last two time steps (fb still holds the previous one), because lattice
        noise often flips sign every step and would otherwise be sampled as a steady force.
        """
        self._measure(_Pops.of(self, "a"))
        F = self.fslab.to_numpy().astype(np.float64)
        self._measure(_Pops.of(self, "b"))
        return 0.5 * (F + self.fslab.to_numpy())

    @ti.kernel
    def _limited(self, src: ti.template()) -> ti.i32:
        n = 0
        for I in ti.grouped(self.flag):
            if self.flag[I] < SOLID:
                _, u = self.state(src, I)
                if u.norm() > V_SOFT * self.v_ref:
                    n += 1
        return n

    def limited(self) -> int:
        """Number of fluid cells where the speed limiter is acting right now."""
        return self._limited(_Pops.of(self, "a"))

    @ti.kernel
    def _accumulate(self, src: ti.template()):
        for I in ti.grouped(self.flag):
            if self.flag[I] < SOLID:
                f = ti.Vector.zero(ti.f32, self.Q)
                for q in ti.static(range(self.Q)):
                    f[q] = src[q][I]
                drho, u = self.moments(f)
                self.mean[I][0] += drho
                for a in ti.static(range(self.D)):
                    self.mean[I][a + 1] += u[a]

    def accumulate(self):
        self._accumulate(_Pops.of(self, "a"))
        self._accumulate(_Pops.of(self, "b"))
        self.n_mean += 2

    def reset_mean(self):
        self.mean.fill(0.0)
        self.n_mean = 0

    def mean_fields(self) -> np.ndarray:
        """(..., D+1): time-mean (rho - 1, u). Pressure is (rho - 1) / 3."""
        return self.mean.to_numpy() / max(self.n_mean, 1)

    def snapshot(self) -> np.ndarray:
        keep, n = self.mean.to_numpy(), self.n_mean
        self.reset_mean()
        self.accumulate()
        out = self.mean.to_numpy() / 2
        self.mean.from_numpy(keep)
        self.n_mean = n
        return out

    # ------------------------------------------------------------------ moving bodies
    @ti.kernel
    def _refill(self, f: ti.template()):
        """Cells that changed from solid to fluid: equilibrium at the mean state of their old-fluid neighbours."""
        for I in ti.grouped(self.flag):
            if self.flag[I] < SOLID and self.flag_old[I] >= SOLID:
                tag = ti.cast(self.flag_old[I], ti.i32) - SOLID
                drho, n = 0.0, 0.0
                for q in ti.static(range(1, self.Q)):
                    J = I + ti.Vector([int(x) for x in self.lat.c[q]])
                    ok = 1
                    for a in ti.static(range(self.D)):
                        if J[a] < 0 or J[a] >= self.shape[a]:
                            ok = 0
                    if ok == 1:
                        if self.flag_old[J] < SOLID and self.flag[J] < SOLID:
                            for p in ti.static(range(self.Q)):
                                drho += f[p][J]
                            n += 1.0
                if n > 0:
                    drho /= n
                u = self.wall_velocity(tag, ti.cast(I, ti.f32) + 0.5)
                for q in ti.static(range(self.Q)):
                    f[q][I] = self.feq(q, drho, u)

    def commit_motion(self):
        """Call after writing a new phi and flag (with flag_old holding the previous flags)."""
        self.classify()
        self._refill(_Pops.of(self, "a"))


class _Pops:
    """Weak-referenceable wrapper so a list of fields can be passed as ti.template()."""

    def __init__(self, fields):
        self.fields = fields

    def __getitem__(self, q):
        return self.fields[q]

    @staticmethod
    def of(s: Solver, which: str) -> "_Pops":
        key = "_pops_" + which
        if not hasattr(s, key):
            setattr(s, key, _Pops(s.fa if which == "a" else s.fb))
        return getattr(s, key)
