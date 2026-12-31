"""One-degree-of-freedom heave model with a first-order aero lag (Phase 1a).

    m h'' = -k (h - h0) - c h' + F_bump(h) - F_a
    tau F_a' = F_qs(h, V) - F_a,        F_qs = q(V) S C(h),   q = rho V^2 / 2

State y = [h, h', F_a].  h is ride height (up positive), F_a >= 0 is downforce.
h0 is the static ride height at V = 0 (gravity is already balanced by the spring preload).

Linearised about an equilibrium h_e, with G = dF_qs/dh and K = k + (bump stiffness if
engaged):

    (m s^2 + c s + K)(tau s + 1) + G = 0
    m tau s^3 + (m + c tau) s^2 + (c + K tau) s + (K + G) = 0

Routh-Hurwitz for this cubic gives the two ways it can go unstable:

    divergence:  K + G < 0                       (normal side, G < -K; tau plays no part)
    Hopf:        G > G_c = c (1/tau + c/m + K tau/m)   (stall side only, since G_c > 0)

All functions accept numpy arrays for h and V and broadcast.
"""

from dataclasses import dataclass, replace

import numpy as np
from scipy.optimize import brentq

from vehicle.aero import AeroLag, PeakedCurve, dynamic_pressure


@dataclass(frozen=True)
class HeaveParams:
    m: float            # kg, mass that heaves
    k: float            # N/m, heave stiffness
    c: float            # N s/m, heave damping
    h0: float           # m, static ride height (V = 0)
    h_bump: float       # m, ride height below which the bump stop / plank is in contact
    k_bump: float       # N/m, contact stiffness
    rho: float          # kg/m^3, air density
    S: float            # m^2, reference area
    curve: PeakedCurve  # C(h)
    lag: AeroLag
    bump_on: bool = True
    aero_on: bool = True

    def with_(self, **changes) -> "HeaveParams":
        return replace(self, **changes)

    @property
    def omega_n(self) -> float:
        return float(np.sqrt(self.k / self.m))

    @property
    def zeta(self) -> float:
        return float(self.c / (2.0 * np.sqrt(self.k * self.m)))


# ----------------------------------------------------------------------------- forces
def f_qs(p: HeaveParams, h, V):
    """Quasi-steady downforce (N)."""
    if not p.aero_on:
        return 0.0 * (np.asarray(h, dtype=float) + np.asarray(V, dtype=float))
    return dynamic_pressure(p.rho, V) * p.S * p.curve.coeff(h)


def dfqs_dh(p: HeaveParams, h, V):
    """G = dF_qs/dh (N/m). Negative on the normal side, positive on the stall side."""
    if not p.aero_on:
        return 0.0 * (np.asarray(h, dtype=float) + np.asarray(V, dtype=float))
    return dynamic_pressure(p.rho, V) * p.S * p.curve.dcoeff_dh(h)


def f_bump(p: HeaveParams, h):
    """One-sided contact force (N, upward) when the ride height is below h_bump."""
    h = np.asarray(h, dtype=float)
    if not p.bump_on:
        return np.zeros_like(h)
    return p.k_bump * np.maximum(p.h_bump - h, 0.0)


def k_total(p: HeaveParams, h):
    """K = spring stiffness plus the bump stop's, if it is engaged at h."""
    h = np.asarray(h, dtype=float)
    return p.k + (p.k_bump * (h < p.h_bump) if p.bump_on else 0.0)


def aero_force(p: HeaveParams, V, y):
    """The downforce actually acting: the lagged state, or F_qs when the lag is off."""
    return y[2] if (p.lag.on and p.aero_on) else f_qs(p, y[0], V)


# ----------------------------------------------------------------------------- dynamics
def rhs(p: HeaveParams, V):
    """Return f(t, y) for speed V. y may be (3,) or (3, n) with V of shape (n,)."""
    tau = p.lag.time_constant(V)
    lagged = p.lag.on and p.aero_on

    def f(t, y):
        h, v, fa = y[0], y[1], y[2]
        fqs = f_qs(p, h, V)
        force = fa if lagged else fqs
        acc = (-p.k * (h - p.h0) - p.c * v + f_bump(p, h) - force) / p.m
        # With the lag off the F_a slot is unused by the dynamics; keep it constant.
        dfa = (fqs - fa) / tau if lagged else 0.0 * fqs
        return np.array([v, acc, dfa + 0.0 * v])

    return f


def mechanical_energy(p: HeaveParams, y):
    """Kinetic + spring + bump-stop potential energy (J), measured from h0."""
    h, v = y[0], y[1]
    pen = np.maximum(p.h_bump - h, 0.0) if p.bump_on else 0.0
    return 0.5 * p.m * v**2 + 0.5 * p.k * (h - p.h0) ** 2 + 0.5 * p.k_bump * pen**2


def powers(p: HeaveParams, V, y):
    """(aero power into the car, damper dissipation), both in W.

    The aero force acts downward, so it does work -F_a * h' on the car.
    dE/dt = aero_power - damper_power exactly (tested).
    """
    return -aero_force(p, V, y) * y[1], p.c * y[1] ** 2


# ----------------------------------------------------------------------------- equilibrium
def static_residual(p: HeaveParams, h, V):
    """Net upward static force at ride height h (N). Zero at equilibrium."""
    return p.k * (p.h0 - h) + f_bump(p, h) - f_qs(p, h, V)


def divergence_index(p: HeaveParams, h):
    """-C'(h) (h0 - h) / C(h): static divergence is possible at ride height h iff this exceeds 1.

    Divergence needs k + G < 0, i.e. k < -q S C'(h). The equilibrium condition is
    k (h0 - h) = q S C(h) (bump stop not engaged). Dividing one by the other removes both
    the stiffness and the speed:  -C'(h) (h0 - h) / C(h) > 1.
    So the spring does not decide WHETHER the car can be sucked down, only at what speed.
    """
    h = np.asarray(h, dtype=float)
    return -p.curve.dcoeff_dh(h) * (p.h0 - h) / p.curve.coeff(h)


@dataclass(frozen=True)
class Equilibrium:
    h: float
    V: float
    statically_stable: bool   # K + G > 0


def equilibria(p: HeaveParams, V: float, n_grid: int = 6001, h_below: float = 0.03) -> list[Equilibrium]:
    """ALL static equilibria at speed V, highest ride height first.

    Downforce only pushes down, so every equilibrium lies at or below h0. The search
    brackets sign changes of the residual on a fine grid and polishes each with brentq.
    A peaked C(h) can give one or three solutions; three means a fold is nearby.
    """
    if V == 0.0 or not p.aero_on:
        return [Equilibrium(p.h0, V, True)]
    h = np.linspace(min(p.h_bump, 0.0) - h_below, p.h0, n_grid)
    r = static_residual(p, h, V)
    out = []
    for i in np.nonzero(np.sign(r[:-1]) * np.sign(r[1:]) < 0)[0]:
        root = brentq(lambda x: float(static_residual(p, x, V)), h[i], h[i + 1], xtol=1e-14, rtol=1e-14)
        stable = float(k_total(p, root) + dfqs_dh(p, root, V)) > 0.0
        out.append(Equilibrium(float(root), V, stable))
    return sorted(out, key=lambda e: -e.h)


def equilibrium_near(p: HeaveParams, V: float, h_guess: float) -> Equilibrium | None:
    """The equilibrium at speed V closest to h_guess (continuation along a branch)."""
    eqs = equilibria(p, V)
    return min(eqs, key=lambda e: abs(e.h - h_guess)) if eqs else None


def primary_branch(p: HeaveParams, speeds) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Follow the equilibrium that starts at h0 as speed rises.

    Returns (h_e, n_equilibria, jumped). `jumped[i]` is True where the branch being
    followed ceased to exist between speeds[i-1] and speeds[i] (a fold: the car would
    snap to another equilibrium). Detected as a change in ride height much larger than
    the local trend allows, coinciding with a change in the number of equilibria.
    """
    speeds = np.asarray(speeds, dtype=float)
    h_e = np.empty_like(speeds)
    count = np.empty(speeds.shape, dtype=int)
    jumped = np.zeros(speeds.shape, dtype=bool)
    h_prev, step_prev = p.h0, 0.0
    for i, V in enumerate(speeds):
        eqs = equilibria(p, float(V))
        count[i] = len(eqs)
        if not eqs:
            h_e[i] = np.nan
            continue
        e = min(eqs, key=lambda e: abs(e.h - h_prev))
        step = e.h - h_prev
        if i > 1 and count[i] != count[i - 1] and abs(step) > 10.0 * abs(step_prev) + 1e-4:
            jumped[i] = True
        h_e[i], h_prev, step_prev = e.h, e.h, step
    return h_e, count, jumped


def fold_speeds(p: HeaveParams, v_lo: float, v_hi: float, n_scan: int = 400, tol: float = 1e-6) -> list[float]:
    """Speeds in [v_lo, v_hi] where the number of equilibria changes (saddle-node folds)."""
    speeds = np.linspace(v_lo, v_hi, n_scan)
    counts = [len(equilibria(p, float(V))) for V in speeds]
    folds = []
    for i in range(1, n_scan):
        if counts[i] != counts[i - 1]:
            a, b, ca = speeds[i - 1], speeds[i], counts[i - 1]
            while b - a > tol:
                mid = 0.5 * (a + b)
                if len(equilibria(p, float(mid))) == ca:
                    a = mid
                else:
                    b = mid
            folds.append(0.5 * (a + b))
    return folds


# ----------------------------------------------------------------------------- linear stability
def jacobian(p: HeaveParams, h_e: float, V: float) -> np.ndarray:
    """Jacobian of the dynamics at an equilibrium. 3x3 with lag, 2x2 without."""
    K = float(k_total(p, h_e))
    G = float(dfqs_dh(p, h_e, V))
    if p.lag.on and p.aero_on:
        tau = float(p.lag.time_constant(V))
        return np.array([[0.0, 1.0, 0.0],
                         [-K / p.m, -p.c / p.m, -1.0 / p.m],
                         [G / tau, 0.0, -1.0 / tau]])
    return np.array([[0.0, 1.0], [-(K + G) / p.m, -p.c / p.m]])


def eigenvalues(p: HeaveParams, h_e: float, V: float) -> np.ndarray:
    return np.linalg.eigvals(jacobian(p, h_e, V))


@dataclass(frozen=True)
class RouthHurwitz:
    K: float                  # N/m, structural stiffness at the equilibrium
    G: float                  # N/m, aero-map slope dF_qs/dh
    tau: float                # s
    G_crit: float             # N/m, Hopf threshold (inf when there is no lag)
    divergence_margin: float  # K + G, > 0 means statically stable
    hopf_margin: float        # G_crit - G, > 0 means no flutter

    @property
    def stable(self) -> bool:
        return self.divergence_margin > 0.0 and self.hopf_margin > 0.0

    @property
    def side(self) -> str:
        return "stall" if self.G > 0.0 else "normal"


def routh_hurwitz(p: HeaveParams, h_e: float, V: float) -> RouthHurwitz:
    K = float(k_total(p, h_e))
    G = float(dfqs_dh(p, h_e, V))
    tau = float(p.lag.time_constant(V)) if (p.lag.on and p.aero_on) else 0.0
    g_crit = p.c * (1.0 / tau + p.c / p.m + K * tau / p.m) if tau > 0.0 else np.inf
    return RouthHurwitz(K, G, tau, g_crit, K + G, g_crit - G)


def hopf_frequency(p: HeaveParams, K: float, tau: float) -> float:
    """Angular frequency (rad/s) of the neutral oscillation exactly at the Hopf boundary."""
    return float(np.sqrt((p.c + K * tau) / (p.m * tau)))


@dataclass(frozen=True)
class Onset:
    kind: str          # "hopf", "divergence" or "none"
    speed: float       # m/s (nan if none)
    h_e: float         # m, equilibrium ride height at onset
    frequency: float   # Hz of the critical mode (0 for divergence)


def find_onset(p: HeaveParams, v_lo: float = 1.0, v_hi: float = 100.0, n_scan: int = 400,
               method: str = "eigenvalues") -> Onset:
    """First loss of stability along the primary branch as speed rises.

    method = "eigenvalues": numerically, from the largest real part of the Jacobian's
                            eigenvalues changing sign.
    method = "routh":       from the closed-form Routh-Hurwitz margin G_crit - G.
    The two are independent routes to the same number; the tests assert they agree.

    A fold (the followed branch disappears) is reported as divergence at the fold speed:
    at a fold a real eigenvalue reaches zero and the car snaps to another equilibrium.
    """
    def margin(V: float, h_guess: float):
        e = equilibrium_near(p, V, h_guess)
        if e is None:
            return None, None
        if method == "routh":
            rh = routh_hurwitz(p, e.h, V)
            return min(rh.hopf_margin, rh.divergence_margin), e.h
        return -float(np.max(eigenvalues(p, e.h, V).real)), e.h

    speeds = np.linspace(v_lo, v_hi, n_scan)
    h_branch, _, jumped = primary_branch(p, speeds)
    prev = None
    for i, V in enumerate(speeds):
        if jumped[i]:
            folds = fold_speeds(p, speeds[i - 1], V, n_scan=8)
            v_fold = folds[0] if folds else float(V)
            return Onset("divergence", v_fold, float(h_branch[i - 1]), 0.0)
        mg, _ = margin(float(V), float(h_branch[i]))
        if mg is None:
            continue
        if prev is not None and prev[1] > 0.0 >= mg:
            v_a, h_a = prev[0], prev[2]
            v_on = brentq(lambda v: margin(v, h_a)[0], v_a, float(V), xtol=1e-10, rtol=1e-12)
            e = equilibrium_near(p, v_on, h_a)
            lam = eigenvalues(p, e.h, v_on)
            crit = lam[np.argmax(lam.real)]
            if abs(crit.imag) > 1e-6:
                return Onset("hopf", float(v_on), e.h, float(abs(crit.imag) / (2.0 * np.pi)))
            return Onset("divergence", float(v_on), e.h, 0.0)
        prev = (float(V), mg, float(h_branch[i]))
    return Onset("none", float("nan"), float("nan"), 0.0)
