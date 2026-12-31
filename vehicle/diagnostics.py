"""Measurements taken from simulated time histories.

These turn a trajectory into the numbers the analysis predicts (growth rate, frequency,
energy per cycle, limit-cycle amplitude), so that prediction and simulation can be
compared like for like.
"""

from dataclasses import dataclass

import numpy as np


def _extrema(t: np.ndarray, x: np.ndarray):
    """Times and values of local extrema of x, refined by a parabola through 3 samples."""
    d = np.diff(x)
    idx = np.nonzero(d[:-1] * d[1:] < 0.0)[0] + 1
    x0, x1, x2 = x[idx - 1], x[idx], x[idx + 1]
    denom = x0 - 2.0 * x1 + x2
    shift = np.where(denom != 0.0, 0.5 * (x0 - x2) / np.where(denom != 0.0, denom, 1.0), 0.0)
    dt = t[1] - t[0]
    return t[idx] + shift * dt, x1 - 0.25 * (x0 - x2) * shift


@dataclass(frozen=True)
class Growth:
    sigma: float      # 1/s, exponential growth rate of the oscillation envelope
    omega: float      # rad/s, oscillation frequency
    n_extrema: int


def envelope_growth(t: np.ndarray, x: np.ndarray, t_start: float = 0.0, t_stop: float | None = None) -> Growth:
    """Fit x ~ exp(sigma t) cos(omega t + phi) from its extrema.

    For an exponentially growing or decaying sinusoid the extrema are spaced exactly half
    a period apart and their magnitudes lie exactly on exp(sigma t), so a straight-line
    fit to log|extremum| gives sigma and the mean spacing gives omega. `x` must be the
    deviation from equilibrium, and the window should start after faster modes have died.
    """
    te, xe = _extrema(t, x)
    keep = te >= t_start
    if t_stop is not None:
        keep &= te <= t_stop
    te, xe = te[keep], np.abs(xe[keep])
    if len(te) < 4:
        raise ValueError("not enough oscillation extrema in the window to fit a growth rate")
    sigma = np.polyfit(te, np.log(xe), 1)[0]
    omega = np.pi / np.mean(np.diff(te))
    return Growth(float(sigma), float(omega), len(te))


def upward_crossings(t: np.ndarray, x: np.ndarray) -> np.ndarray:
    """Times at which x crosses zero going up (linear interpolation between samples)."""
    i = np.nonzero((x[:-1] < 0.0) & (x[1:] >= 0.0))[0]
    return t[i] - x[i] * (t[i + 1] - t[i]) / (x[i + 1] - x[i])


def cycle_integrals(t: np.ndarray, x: np.ndarray, *signals: np.ndarray):
    """Integrate each signal over every full cycle of x (cycles run between upward crossings).

    Returns (t_mid, [integral per cycle for each signal]).
    """
    tc = upward_crossings(t, x)
    if len(tc) < 2:
        return np.array([]), [np.array([]) for _ in signals]
    out = []
    for s in signals:
        cum = np.concatenate([[0.0], np.cumsum(0.5 * (s[1:] + s[:-1]) * np.diff(t))])
        out.append(np.diff(np.interp(tc, t, cum)))
    return 0.5 * (tc[1:] + tc[:-1]), out


@dataclass(frozen=True)
class Oscillation:
    amplitude: float   # half the peak-to-peak range over the window
    frequency: float   # Hz (0 if fewer than two cycles in the window)
    mean: float


def steady_oscillation(t: np.ndarray, x: np.ndarray, window: float) -> Oscillation:
    """Amplitude, frequency and mean of x over the last `window` seconds."""
    keep = t >= t[-1] - window
    tw, xw = t[keep], x[keep]
    mean = float(np.mean(xw))
    tc = upward_crossings(tw, xw - mean)
    freq = float(1.0 / np.mean(np.diff(tc))) if len(tc) >= 3 else 0.0
    return Oscillation(float(0.5 * (xw.max() - xw.min())), freq, mean)
