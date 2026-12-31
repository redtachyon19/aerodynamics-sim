"""Heave-and-pitch vehicle model with tires, bump stops and lagged aero (Phase 1b).

Geometry and signs
------------------
x points downstream (rearward), z up. The sprung body has heave z (up positive) and
pitch theta (nose-up positive), both measured from the static V = 0 equilibrium, so
gravity is already balanced by the spring preloads and does not appear.

    front axle is a distance a ahead of the centre of mass, rear axle b behind it
    body displacement at the axles:   s_f = z + a theta,    s_r = z - b theta
    ride heights:                     h_f = h_f0 + s_f,     h_r = h_r0 + s_r

Each axle (two wheels lumped together) is a quarter-car-style chain:

    body --[ k_s parallel c_s ]-- hub (mass m_u, displacement u) --[ k_t ]-- ground

The hub mass is a deliberate addition to the brief's state list. The brief asks for
"tire vertical stiffness in series"; a tire in series with a damper needs *some* state
for the point between them. Giving that point its real mass keeps the equations regular
when damping is switched off (a massless node would turn the ODE into an algebraic
constraint) and adds only two illustrative parameters. With `tire_on = False` the tire
is rigid and the hubs are locked (u = 0).

Bump stops are modelled as plank contact: a one-sided spring between body and ground
that engages when the ride height at that axle drops below h_bump.

State (10): y = [z, theta, z', theta', u_f, u_f', u_r, u_r', F_f, F_r]
F_f, F_r are the lagged aero loads on the front and rear axle (downforce positive):

    tau F_i' = q S C_i(h_f, h_r) - F_i

Equations of motion:

    P_i = -k_s,i (s_i - u_i) - c_s,i (s_i' - u_i')     suspension force on the body (up)
    B_i = k_b,i max(h_b,i - h_i, 0)                    plank contact (up)
    N_i = P_i + B_i - F_i                              net upward force at axle i
    m_s z''     = N_f + N_r
    I_y theta'' = a N_f - b N_r
    m_u,i u_i'' = -P_i - k_t,i u_i

Everything broadcasts: y may be (10,) or (10, n) with V of shape (n,).
"""

from dataclasses import dataclass, replace

import numpy as np
from scipy.optimize import brentq, root

from vehicle.aero import AeroLag, TwoStationMap, dynamic_pressure

Z, TH, VZ, VTH, UF, VUF, UR, VUR, FF, FR = range(10)
STATE_NAMES = ["z", "theta", "z_dot", "theta_dot", "u_f", "u_f_dot", "u_r", "u_r_dot", "F_f", "F_r"]


@dataclass(frozen=True)
class Axle:
    k_s: float       # N/m, suspension heave rate of the axle (both wheels plus any heave spring)
    c_s: float       # N s/m, suspension damping of the axle
    k_t: float       # N/m, vertical stiffness of the two tires
    m_u: float       # kg, unsprung mass of the axle (two wheel assemblies)
    h_static: float  # m, ride height at V = 0
    h_bump: float    # m, ride height at which the plank / bump stop engages
    k_bump: float    # N/m, contact stiffness

    def k_series(self, tire_on: bool = True) -> float:
        """Static stiffness body-to-ground: spring and tire in series."""
        return self.k_s * self.k_t / (self.k_s + self.k_t) if tire_on else self.k_s


@dataclass(frozen=True)
class HeavePitchParams:
    m_s: float     # kg, sprung mass
    I_y: float     # kg m^2, sprung pitch inertia about the centre of mass
    a: float       # m, centre of mass to front axle
    b: float       # m, centre of mass to rear axle
    front: Axle
    rear: Axle
    rho: float
    S: float
    aero: TwoStationMap   # anything with axle_coeffs(h_f, h_r) and axle_coeff_jac(h_f, h_r)
    lag: AeroLag
    tire_on: bool = True
    bump_on: bool = True
    pitch_on: bool = True
    aero_on: bool = True

    def with_(self, **changes) -> "HeavePitchParams":
        return replace(self, **changes)

    @property
    def wheelbase(self) -> float:
        return self.a + self.b

    @property
    def lagged(self) -> bool:
        return self.lag.on and self.aero_on

    def active_states(self) -> list[int]:
        """States that actually evolve under the current toggles."""
        idx = [Z, VZ]
        if self.pitch_on:
            idx += [TH, VTH]
        if self.tire_on:
            idx += [UF, VUF, UR, VUR]
        if self.lagged:
            idx += [FF, FR]
        return sorted(idx)


# ----------------------------------------------------------------------------- kinematics and forces
def axle_displacements(p: HeavePitchParams, y):
    return y[Z] + p.a * y[TH], y[Z] - p.b * y[TH]


def ride_heights(p: HeavePitchParams, y):
    s_f, s_r = axle_displacements(p, y)
    return p.front.h_static + s_f, p.rear.h_static + s_r


def qs_axle_loads(p: HeavePitchParams, V, h_f, h_r):
    """Quasi-steady aero load on each axle (N, downforce positive)."""
    if not p.aero_on:
        zero = 0.0 * (np.asarray(h_f, dtype=float) + np.asarray(V, dtype=float))
        return zero, zero
    c_f, c_r = p.aero.axle_coeffs(h_f, h_r)
    qS = dynamic_pressure(p.rho, V) * p.S
    return qS * c_f, qS * c_r


def aero_loads(p: HeavePitchParams, V, y):
    """Aero loads actually acting: the lagged states, or the quasi-steady values if lag is off."""
    if p.lagged:
        return y[FF], y[FR]
    return qs_axle_loads(p, V, *ride_heights(p, y))


def bump_forces(p: HeavePitchParams, h_f, h_r):
    if not p.bump_on:
        return 0.0 * h_f, 0.0 * h_r
    return (p.front.k_bump * np.maximum(p.front.h_bump - h_f, 0.0),
            p.rear.k_bump * np.maximum(p.rear.h_bump - h_r, 0.0))


def suspension_forces(p: HeavePitchParams, y):
    """(P_f, P_r): spring + damper force on the body at each axle (N, up positive)."""
    s_f, s_r = axle_displacements(p, y)
    sd_f, sd_r = y[VZ] + p.a * y[VTH], y[VZ] - p.b * y[VTH]
    return (-p.front.k_s * (s_f - y[UF]) - p.front.c_s * (sd_f - y[VUF]),
            -p.rear.k_s * (s_r - y[UR]) - p.rear.c_s * (sd_r - y[VUR]))


# ----------------------------------------------------------------------------- dynamics
def rhs(p: HeavePitchParams, V):
    tau = p.lag.time_constant(V)

    def f(t, y):
        h_f, h_r = ride_heights(p, y)
        P_f, P_r = suspension_forces(p, y)
        B_f, B_r = bump_forces(p, h_f, h_r)
        Fq_f, Fq_r = qs_axle_loads(p, V, h_f, h_r)
        A_f, A_r = (y[FF], y[FR]) if p.lagged else (Fq_f, Fq_r)
        N_f, N_r = P_f + B_f - A_f, P_r + B_r - A_r
        zero = 0.0 * N_f
        d = [None] * 10
        d[Z] = y[VZ] + zero
        d[VZ] = (N_f + N_r) / p.m_s
        if p.pitch_on:
            d[TH] = y[VTH] + zero
            d[VTH] = (p.a * N_f - p.b * N_r) / p.I_y
        else:
            d[TH] = d[VTH] = zero
        if p.tire_on:
            d[UF] = y[VUF] + zero
            d[VUF] = (-P_f - p.front.k_t * y[UF]) / p.front.m_u
            d[UR] = y[VUR] + zero
            d[VUR] = (-P_r - p.rear.k_t * y[UR]) / p.rear.m_u
        else:
            d[UF] = d[VUF] = d[UR] = d[VUR] = zero
        if p.lagged:
            d[FF] = (Fq_f - y[FF]) / tau
            d[FR] = (Fq_r - y[FR]) / tau
        else:
            d[FF] = d[FR] = zero
        return np.array(d)

    return f


def mechanical_energy(p: HeavePitchParams, y):
    """Kinetic + elastic energy (J) of body, hubs, springs, tires and bump stops."""
    s_f, s_r = axle_displacements(p, y)
    h_f, h_r = ride_heights(p, y)
    e = 0.5 * p.m_s * y[VZ] ** 2 + 0.5 * p.I_y * y[VTH] ** 2
    e = e + 0.5 * p.front.m_u * y[VUF] ** 2 + 0.5 * p.rear.m_u * y[VUR] ** 2
    e = e + 0.5 * p.front.k_s * (s_f - y[UF]) ** 2 + 0.5 * p.rear.k_s * (s_r - y[UR]) ** 2
    e = e + 0.5 * p.front.k_t * y[UF] ** 2 + 0.5 * p.rear.k_t * y[UR] ** 2
    if p.bump_on:
        e = e + 0.5 * p.front.k_bump * np.maximum(p.front.h_bump - h_f, 0.0) ** 2
        e = e + 0.5 * p.rear.k_bump * np.maximum(p.rear.h_bump - h_r, 0.0) ** 2
    return e


def powers(p: HeavePitchParams, V, y):
    """(aero power in, damper dissipation) in W, each split (front, rear).

    dE/dt = sum(aero) - sum(dissipation) exactly (tested).
    """
    A_f, A_r = aero_loads(p, V, y)
    sd_f, sd_r = y[VZ] + p.a * y[VTH], y[VZ] - p.b * y[VTH]
    aero = (-A_f * sd_f, -A_r * sd_r)
    diss = (p.front.c_s * (sd_f - y[VUF]) ** 2, p.rear.c_s * (sd_r - y[VUR]) ** 2)
    return aero, diss


# ----------------------------------------------------------------------------- equilibrium
def static_residual(p: HeavePitchParams, V: float, s):
    """Net upward static force at each axle (N) for body displacements s = (s_f, s_r).

    Force and moment balance of the body are equivalent to zero net force at each axle
    (two independent equations), and at rest the hub sits where spring and tire balance,
    so each axle acts as its series stiffness.
    """
    s_f, s_r = s
    h_f, h_r = p.front.h_static + s_f, p.rear.h_static + s_r
    B_f, B_r = bump_forces(p, np.asarray(h_f, dtype=float), np.asarray(h_r, dtype=float))
    F_f, F_r = qs_axle_loads(p, V, h_f, h_r)
    return np.array([-p.front.k_series(p.tire_on) * s_f + B_f - F_f,
                     -p.rear.k_series(p.tire_on) * s_r + B_r - F_r])


def state_from_axle_displacements(p: HeavePitchParams, V: float, s_f: float, s_r: float) -> np.ndarray:
    """Full 10-state equilibrium vector for given static axle displacements."""
    y = np.zeros(10)
    L = p.wheelbase
    y[Z] = (p.b * s_f + p.a * s_r) / L
    y[TH] = (s_f - s_r) / L
    if p.tire_on:
        y[UF] = p.front.k_s * s_f / (p.front.k_s + p.front.k_t)
        y[UR] = p.rear.k_s * s_r / (p.rear.k_s + p.rear.k_t)
    if p.lagged:
        y[FF], y[FR] = qs_axle_loads(p, V, p.front.h_static + s_f, p.rear.h_static + s_r)
    return y


def equilibrium(p: HeavePitchParams, V: float, guess=(0.0, 0.0)) -> np.ndarray | None:
    """Equilibrium state near `guess` = (s_f, s_r), or None if the solver does not converge."""
    if p.pitch_on:
        sol = root(lambda s: static_residual(p, V, s), np.asarray(guess, dtype=float), method="hybr", tol=1e-13)
        # Judge convergence by the residual itself (forces are ~1e4 N, so 1e-6 N is a relative
        # 1e-10). MINPACK often reports "no progress" once it has reached round-off.
        if np.max(np.abs(static_residual(p, V, sol.x))) > 1e-6:
            return None
        s_f, s_r = sol.x
    else:
        # Pitch locked: s_f = s_r = z and only the total vertical force must vanish.
        g = lambda z: float(np.sum(static_residual(p, V, (z, z))))
        z0 = float(np.mean(guess))
        lo, hi = z0 - 1e-3, z0 + 1e-3
        for _ in range(60):
            if g(lo) * g(hi) < 0.0:
                break
            lo, hi = lo - 2.0 * (z0 - lo), hi + 2.0 * (hi - z0)
        else:
            return None
        s_f = s_r = brentq(g, lo, hi, xtol=1e-15, rtol=1e-14)
    return state_from_axle_displacements(p, V, float(s_f), float(s_r))


def all_equilibria(p: HeavePitchParams, V: float, n: int = 161, span: float = 0.03) -> list[np.ndarray]:
    """Every equilibrium whose ride heights lie between `span` below the bump stops and static.

    Scans a grid of (h_f, h_r), keeps cells where both axle residuals change sign, polishes
    each with a root solve and removes duplicates. Used to detect multiple equilibria.
    """
    sf = np.linspace(p.front.h_bump - span - p.front.h_static, 0.0, n)
    sr = np.linspace(p.rear.h_bump - span - p.rear.h_static, 0.0, n)
    SF, SR = np.meshgrid(sf, sr, indexing="ij")
    R = static_residual(p, V, (SF, SR))
    found: list[np.ndarray] = []

    def changes(r):
        c = np.stack([r[:-1, :-1], r[1:, :-1], r[:-1, 1:], r[1:, 1:]])
        return (c.min(axis=0) <= 0.0) & (c.max(axis=0) >= 0.0)

    for i, j in zip(*np.nonzero(changes(R[0]) & changes(R[1]))):
        y = equilibrium(p, V, guess=(0.5 * (sf[i] + sf[i + 1]), 0.5 * (sr[j] + sr[j + 1])))
        if y is None:
            continue
        h = np.array(ride_heights(p, y))
        if all(np.max(np.abs(h - np.array(ride_heights(p, o)))) > 1e-7 for o in found):
            found.append(y)
    return found


def equilibrium_branch(p: HeavePitchParams, speeds) -> list[np.ndarray | None]:
    """Follow the equilibrium from rest as speed rises (each solve starts from the previous)."""
    out, guess = [], (0.0, 0.0)
    for V in np.asarray(speeds, dtype=float):
        y = equilibrium(p, float(V), guess)
        out.append(y)
        if y is not None:
            guess = axle_displacements(p, y)
    return out


# ----------------------------------------------------------------------------- linear stability
def jacobian_numerical(p: HeavePitchParams, V: float, y_e: np.ndarray, rel: float = 1e-6) -> np.ndarray:
    """Central-difference Jacobian over the active states."""
    f = rhs(p, V)
    idx = p.active_states()
    scale = np.array([1e-3, 1e-3, 1e-2, 1e-2, 1e-3, 1e-2, 1e-3, 1e-2, 1e3, 1e3])  # typical magnitudes
    J = np.empty((len(idx), len(idx)))
    for col, j in enumerate(idx):
        d = rel * scale[j]
        yp, ym = y_e.copy(), y_e.copy()
        yp[j] += d
        ym[j] -= d
        J[:, col] = (f(0.0, yp)[idx] - f(0.0, ym)[idx]) / (2.0 * d)
    return J


def jacobian_analytical(p: HeavePitchParams, V: float, y_e: np.ndarray) -> np.ndarray:
    """Jacobian assembled from the equations of motion, over the active states."""
    h_f, h_r = ride_heights(p, y_e)
    J = np.zeros((10, 10))
    # dN_i/dy rows, where N_i = P_i + B_i - A_i.
    ds = {"f": {Z: 1.0, TH: p.a}, "r": {Z: 1.0, TH: -p.b}}          # ds_i/dy
    dsd = {"f": {VZ: 1.0, VTH: p.a}, "r": {VZ: 1.0, VTH: -p.b}}     # ds_i'/dy
    axles = {"f": (p.front, UF, VUF, FF, h_f), "r": (p.rear, UR, VUR, FR, h_r)}
    dP = {k: np.zeros(10) for k in axles}
    dN = {k: np.zeros(10) for k in axles}
    for key, (ax, iu, ivu, iF, h) in axles.items():
        for j, v in ds[key].items():
            dP[key][j] += -ax.k_s * v
        for j, v in dsd[key].items():
            dP[key][j] += -ax.c_s * v
        dP[key][iu] += ax.k_s
        dP[key][ivu] += ax.c_s
        dN[key] += dP[key]
        if p.bump_on and h < ax.h_bump:
            for j, v in ds[key].items():
                dN[key][j] += -ax.k_bump * v
        if p.lagged:
            dN[key][iF] += -1.0
    if p.aero_on:
        qS = float(dynamic_pressure(p.rho, V)) * p.S
        dC = p.aero.axle_coeff_jac(h_f, h_r)  # [axle][height]
        dh = (ds["f"], ds["r"])               # dh_f/dy, dh_r/dy
        tau = float(p.lag.time_constant(V)) if p.lagged else None
        for row, key, iF in ((0, "f", FF), (1, "r", FR)):
            for col in (0, 1):
                for j, v in dh[col].items():
                    if p.lagged:
                        J[iF, j] += qS * dC[row, col] * v / tau
                    else:
                        dN[key][j] += -qS * dC[row, col] * v
            if p.lagged:
                J[iF, iF] += -1.0 / tau
    J[Z, VZ] = 1.0
    J[VZ] = (dN["f"] + dN["r"]) / p.m_s
    J[TH, VTH] = 1.0
    J[VTH] = (p.a * dN["f"] - p.b * dN["r"]) / p.I_y
    J[UF, VUF] = 1.0
    J[VUF] = -dP["f"] / p.front.m_u
    J[VUF, UF] += -p.front.k_t / p.front.m_u
    J[UR, VUR] = 1.0
    J[VUR] = -dP["r"] / p.rear.m_u
    J[VUR, UR] += -p.rear.k_t / p.rear.m_u
    idx = p.active_states()
    return J[np.ix_(idx, idx)]


def eigen(p: HeavePitchParams, V: float, y_e: np.ndarray):
    """(eigenvalues, eigenvectors over active states)."""
    return np.linalg.eig(jacobian_analytical(p, V, y_e))


@dataclass(frozen=True)
class Onset:
    kind: str            # "hopf", "divergence" or "none"
    speed: float         # m/s
    h_f: float           # m, equilibrium front ride height at onset
    h_r: float           # m, equilibrium rear ride height at onset
    frequency: float     # Hz
    front_rear_ratio: float   # |s_f| / |s_r| of the critical mode shape (1 = pure heave)
    front_rear_phase: float   # rad, phase of s_f relative to s_r (pi = pure pitch about a point between the axles)


def mode_shape(p: HeavePitchParams, vec: np.ndarray) -> tuple[float, float]:
    """Front/rear axle motion amplitude ratio and relative phase for an eigenvector."""
    idx = p.active_states()
    z = vec[idx.index(Z)]
    th = vec[idx.index(TH)] if p.pitch_on else 0.0
    s_f, s_r = z + p.a * th, z - p.b * th
    return float(abs(s_f) / max(abs(s_r), 1e-300)), float(np.angle(s_f / s_r)) if abs(s_r) > 0 else 0.0


def find_onset(p: HeavePitchParams, v_lo: float = 1.0, v_hi: float = 100.0, n_scan: int = 300) -> Onset:
    """First loss of stability along the equilibrium branch that starts at rest."""
    def max_real(V, guess):
        y = equilibrium(p, V, guess)
        if y is None:
            return None, None
        return float(np.max(np.linalg.eigvals(jacobian_analytical(p, V, y)).real)), y

    speeds = np.linspace(v_lo, v_hi, n_scan)
    guess, prev = (0.0, 0.0), None
    for V in speeds:
        mr, y = max_real(float(V), guess)
        if y is None or (prev is not None and np.max(np.abs(np.array(axle_displacements(p, y)) - prev[3])) > 5e-3):
            # The branch ended or the solver jumped to a different equilibrium: a fold.
            h = ride_heights(p, prev[2]) if prev is not None else (np.nan, np.nan)
            return Onset("divergence", float(V), float(h[0]), float(h[1]), 0.0, np.nan, np.nan)
        s_now = np.array(axle_displacements(p, y))
        if prev is not None and prev[1] < 0.0 <= mr:
            g0 = tuple(prev[3])
            v_on = brentq(lambda v: max_real(v, g0)[0], prev[0], float(V), xtol=1e-10, rtol=1e-12)
            y_on = equilibrium(p, v_on, g0)
            lam, vecs = eigen(p, v_on, y_on)
            i = int(np.argmax(lam.real))
            h_f, h_r = ride_heights(p, y_on)
            ratio, phase = mode_shape(p, vecs[:, i])
            if abs(lam[i].imag) > 1e-6:
                return Onset("hopf", float(v_on), float(h_f), float(h_r), float(abs(lam[i].imag) / (2 * np.pi)), ratio, phase)
            return Onset("divergence", float(v_on), float(h_f), float(h_r), 0.0, ratio, phase)
        prev, guess = (float(V), mr, y, s_now), tuple(s_now)
    return Onset("none", float("nan"), float("nan"), float("nan"), 0.0, float("nan"), float("nan"))
