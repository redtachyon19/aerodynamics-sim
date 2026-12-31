"""Aerodynamic force models for the vehicle model.

Everything here is an ASSUMED, illustrative aero map (Phase 1). It encodes the one
qualitative feature the project is about: downforce against ride height has a peak.
Above the peak (the "normal" side) downforce rises as the car gets lower; below it
(the "stall" side) downforce falls as the car gets lower. No number in this file comes
from a real car. In Phase 4 the tunnel's tabulated map replaces it through the same
interface (`axle_coeffs`, `axle_coeff_jac`).

Conventions: SI units. Ride height h is positive up. Force coefficients are positive
for downforce. F = q * S * C with q = 0.5 * rho * V^2.
"""

from dataclasses import dataclass

import numpy as np


def dynamic_pressure(rho: float, V):
    return 0.5 * rho * np.asarray(V, dtype=float) ** 2


@dataclass(frozen=True)
class PeakedCurve:
    """C(h) = c_far + c_ground * g(h / h_peak),  g(x) = x^a * exp((a/b) * (1 - x^b)).

    g has a single maximum g(1) = 1 for any a, b > 0, so `h_peak` IS the peak location
    and `c_far + c_ground` IS the peak value: the two things the sensitivity study varies.
    Shape parameters:
      a  stall-side exponent: g ~ x^a as x -> 0 (how the suction collapses near the ground)
      b  normal-side decay:   g ~ exp(-(a/b) x^b) for x >> 1 (how fast ground effect fades)
    Curvature at the peak is g''(1) = -a*b: larger a*b means a sharper peak.
    """

    c_far: float      # ride-height-independent part (wings, upper body)
    c_ground: float   # ground-effect part at its peak
    h_peak: float     # m, ride height of maximum downforce
    a: float = 1.0
    b: float = 1.0

    def g(self, h):
        x = np.maximum(np.asarray(h, dtype=float), 0.0) / self.h_peak
        return x**self.a * np.exp((self.a / self.b) * (1.0 - x**self.b))

    def dg_dh(self, h):
        h = np.asarray(h, dtype=float)
        x = np.maximum(h, 0.0) / self.h_peak
        # d/dx [x^a exp((a/b)(1 - x^b))] = a x^(a-1) (1 - x^b) exp((a/b)(1 - x^b))
        # (written with x^(a-1) rather than g/x so that it is finite at x = 0 for a >= 1)
        dgdx = self.a * x ** (self.a - 1.0) * (1.0 - x**self.b) * np.exp((self.a / self.b) * (1.0 - x**self.b))
        return np.where(h > 0.0, dgdx / self.h_peak, 0.0)

    def coeff(self, h):
        return self.c_far + self.c_ground * self.g(h)

    def dcoeff_dh(self, h):
        return self.c_ground * self.dg_dh(h)


@dataclass(frozen=True)
class AeroLag:
    """First-order lag between the quasi-steady force and the force actually felt.

        tau * dF/dt = F_qs - F

    mode = "constant":   tau is a fixed time (the brief's model).
    mode = "convective": tau = kappa * length / V. The floor's flow field needs roughly
                         one passage of air along the floor to re-establish itself, so
                         the lag is a fixed number of floor lengths of travel, not a fixed
                         time. tau then shrinks as the car goes faster.
    mode = "off":        no lag, F = F_qs instantly (tau = 0).
    """

    mode: str = "constant"
    tau: float = 0.03      # s, used when mode == "constant"
    kappa: float = 0.5     # floor lengths of travel, used when mode == "convective"
    length: float = 3.5    # m, floor length, used when mode == "convective"
    v_floor: float = 1.0   # m/s, avoids tau -> infinity at standstill (no aero there anyway)

    def __post_init__(self):
        if self.mode not in ("constant", "convective", "off"):
            raise ValueError(f"unknown lag mode {self.mode!r}")

    @property
    def on(self) -> bool:
        return self.mode != "off"

    def time_constant(self, V):
        V = np.asarray(V, dtype=float)
        if self.mode == "off":
            return np.zeros_like(V)
        if self.mode == "constant":
            return np.full_like(V, self.tau)
        return self.kappa * self.length / np.maximum(V, self.v_floor)


@dataclass(frozen=True)
class TwoStationMap:
    """Assumed 2D aero map: axle load coefficients as functions of (h_f, h_r).

    Four lumped elements along the wheelbase, each at a position xi measured from the
    front axle as a fraction of the wheelbase (xi = 0 front axle, xi = 1 rear axle):

      front wing   constant coefficient at xi_wing_front (< 0: ahead of the front axle)
      rear wing    constant coefficient at xi_wing_rear  (> 1: behind the rear axle)
      front floor  ground-effect element at xi_floor_front, share (1 - w_rear)
      rear floor   ground-effect element at xi_floor_rear,  share w_rear

    Each floor element sees the local ride height at its own station (linear between
    the axles) and follows the same peaked shape g. A vertical force at xi puts a
    fraction xi on the rear axle and 1 - xi on the front (moment balance), so the
    centre of pressure moves as the two floor elements stall at different times.

    In pure heave (h_f = h_r = h) the total reduces exactly to
    PeakedCurve(c_wing_front + c_wing_rear, c_ground, h_peak, a, b).
    """

    c_wing_front: float
    xi_wing_front: float
    c_wing_rear: float
    xi_wing_rear: float
    c_ground: float
    h_peak: float
    a: float = 1.0
    b: float = 1.0
    w_rear: float = 0.6
    xi_floor_front: float = 0.35
    xi_floor_rear: float = 0.8

    def _shape(self) -> PeakedCurve:
        return PeakedCurve(0.0, 1.0, self.h_peak, self.a, self.b)

    def _elements(self):
        """(xi, share of c_ground) for the two floor elements."""
        return ((self.xi_floor_front, 1.0 - self.w_rear), (self.xi_floor_rear, self.w_rear))

    def axle_coeffs(self, h_f, h_r):
        """(C_front, C_rear): downforce coefficient carried by each axle."""
        h_f = np.asarray(h_f, dtype=float)
        h_r = np.asarray(h_r, dtype=float)
        shape = self._shape()
        c_f = self.c_wing_front * (1.0 - self.xi_wing_front) + self.c_wing_rear * (1.0 - self.xi_wing_rear)
        c_r = self.c_wing_front * self.xi_wing_front + self.c_wing_rear * self.xi_wing_rear
        c_f = c_f + 0.0 * h_f
        c_r = c_r + 0.0 * h_f
        for xi, share in self._elements():
            c = self.c_ground * share * shape.g(h_f + xi * (h_r - h_f))
            c_f = c_f + (1.0 - xi) * c
            c_r = c_r + xi * c
        return c_f, c_r

    def axle_coeff_jac(self, h_f, h_r):
        """[[dC_f/dh_f, dC_f/dh_r], [dC_r/dh_f, dC_r/dh_r]] (units 1/m)."""
        h_f = np.asarray(h_f, dtype=float)
        h_r = np.asarray(h_r, dtype=float)
        shape = self._shape()
        j = np.zeros((2, 2) + np.broadcast(h_f, h_r).shape)
        for xi, share in self._elements():
            dc = self.c_ground * share * shape.dg_dh(h_f + xi * (h_r - h_f))
            # station height = (1 - xi) h_f + xi h_r
            j[0, 0] += (1.0 - xi) * dc * (1.0 - xi)
            j[0, 1] += (1.0 - xi) * dc * xi
            j[1, 0] += xi * dc * (1.0 - xi)
            j[1, 1] += xi * dc * xi
        return j

    def total_and_cp(self, h_f, h_r):
        """(C_total, xi_cp): total coefficient and centre of pressure (fraction of wheelbase)."""
        c_f, c_r = self.axle_coeffs(h_f, h_r)
        total = c_f + c_r
        return total, c_r / total


def pchip_slopes(x, y):
    """Monotone cubic (Fritsch-Carlson, as scipy's PCHIP) node slopes. y: (n, ...).

    Written out rather than taken from scipy because web/src/vehicle.ts must reproduce it.
    """
    x, y = np.asarray(x, float), np.asarray(y, float)
    h = np.diff(x).reshape((-1,) + (1,) * (y.ndim - 1))
    d = np.diff(y, axis=0) / h
    m = np.zeros_like(y)
    if len(x) == 2:
        m[:] = d[0]
        return m
    w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]
    same = d[:-1] * d[1:] > 0
    with np.errstate(divide="ignore", invalid="ignore"):
        m[1:-1] = np.where(same, (w1 + w2) / (w1 / d[:-1] + w2 / d[1:]), 0.0)
    m[0], m[-1] = d[0], d[-1]
    return m


@dataclass(frozen=True)
class TableMap:
    """Aero map measured in the tunnel: axle CzS on a grid of (mean ride height, rake).

    mean = (h_f + h_r) / 2, rake = h_r - h_f, both in metres. PCHIP in mean height (it adds no
    peaks that are not in the data), linear in rake. Outside the grid the coefficient is held at the edge value.
    Coefficients are already multiplied by the reference area; use S = 1 with this map.
    """

    mean: np.ndarray       # (n,)
    rake: np.ndarray       # (m,)
    front: np.ndarray      # (n, m)
    rear: np.ndarray       # (n, m)

    def _eval(self, tab, h, r):
        slopes = pchip_slopes(self.mean, tab)
        h, r = np.broadcast_arrays(np.asarray(h, float), np.asarray(r, float))
        hc = np.clip(h, self.mean[0], self.mean[-1])
        i = np.clip(np.searchsorted(self.mean, hc, side="right") - 1, 0, len(self.mean) - 2)
        rc = np.clip(r, self.rake[0], self.rake[-1])
        j = np.clip(np.searchsorted(self.rake, rc, side="right") - 1, 0, len(self.rake) - 2)
        L = self.mean[i + 1] - self.mean[i]
        t = (hc - self.mean[i]) / L
        dr = self.rake[j + 1] - self.rake[j]
        s = (rc - self.rake[j]) / dr

        def col(q):
            a, b, ma, mb = tab[i, q], tab[i + 1, q], slopes[i, q] * L, slopes[i + 1, q] * L
            v = a * (2 * t**3 - 3 * t**2 + 1) + b * (3 * t**2 - 2 * t**3) + ma * (t**3 - 2 * t**2 + t) + mb * (t**3 - t**2)
            d = (a * (6 * t**2 - 6 * t) + b * (6 * t - 6 * t**2) + ma * (3 * t**2 - 4 * t + 1) + mb * (3 * t**2 - 2 * t)) / L
            return v, np.where(h == hc, d, 0.0)

        (v0, d0), (v1, d1) = col(j), col(j + 1)
        return v0 + s * (v1 - v0), d0 + s * (d1 - d0), np.where(r == rc, (v1 - v0) / dr, 0.0)

    def axle_coeffs(self, h_f, h_r):
        h_f, h_r = np.asarray(h_f, float), np.asarray(h_r, float)
        m, r = 0.5 * (h_f + h_r), h_r - h_f
        return self._eval(self.front, m, r)[0], self._eval(self.rear, m, r)[0]

    def axle_coeff_jac(self, h_f, h_r):
        h_f, h_r = np.asarray(h_f, float), np.asarray(h_r, float)
        m, r = 0.5 * (h_f + h_r), h_r - h_f
        j = np.zeros((2, 2) + np.broadcast(h_f, h_r).shape)
        for row, tab in enumerate((self.front, self.rear)):
            _, dm, dr = self._eval(tab, m, r)
            j[row, 0], j[row, 1] = 0.5 * dm - dr, 0.5 * dm + dr
        return j

    def total_and_cp(self, h_f, h_r):
        c_f, c_r = self.axle_coeffs(h_f, h_r)
        return c_f + c_r, c_r / (c_f + c_r)
