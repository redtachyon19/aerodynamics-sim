"""Time integration for the vehicle models.

Why fixed-step RK4 is the production integrator (and when it would not be)
--------------------------------------------------------------------------
The brief asks for the choice to be justified, with stiffness in mind.

* Stiffness check. The fastest rates in the model are the aero lag (1/tau), the
  wheel-hop mode sqrt((k_s + k_t)/m_u) and the bump-stop contact mode
  sqrt((k + k_bump)/m). For the illustrative parameters these are all below about
  400 rad/s, while the porpoising mode is near 25-40 rad/s: a spread of ~10x. That
  is not stiff. RK4 is stable for |lambda| * dt < 2.78, so dt = 0.5 ms tolerates
  rates up to ~5600 rad/s, a margin of more than 10x. `stability_margin` below
  computes this from the actual Jacobian, and the tests assert it.
* The browser simulator must run the same model in TypeScript. A fixed-step explicit
  method can be ported line for line and compared trajectory against trajectory;
  an adaptive implicit solver cannot.
* The bump stop is a kink (the stiffness jumps), so any method drops to low order at
  the instant of contact. Fixed small steps make that error small and predictable.

`reference_solution` wraps scipy's adaptive solvers with tight tolerances. It is used
only to verify RK4 (see tests), never to produce results. If a future parameter set
made the system genuinely stiff (say tau < 1 ms), the stability margin test would
fail and the right move would be an implicit method, not a smaller RK4 step.

All right-hand sides are written with numpy broadcasting, so `y` may have shape
(n_state,) for one car or (n_state, n_cases) to integrate many cases (for example
many speeds) in one pass.
"""

from typing import Callable

import numpy as np
from scipy.integrate import solve_ivp

RK4_STABILITY_LIMIT = 2.785  # |lambda| * dt on the negative real axis


def rk4(f: Callable, y0, t_end: float, dt: float, sample_every: int = 1):
    """Classical 4th-order Runge-Kutta with a fixed step.

    Returns (t, y) with t of shape (n_samples,) and y of shape (n_samples,) + y0.shape.
    The step is adjusted slightly so that an integer number of steps lands on t_end.
    """
    y = np.array(y0, dtype=float)
    n_steps = int(round(t_end / dt))
    dt = t_end / n_steps
    n_samples = n_steps // sample_every + 1
    ts = np.empty(n_samples)
    ys = np.empty((n_samples,) + y.shape)
    ts[0], ys[0] = 0.0, y
    j = 1
    for i in range(n_steps):
        t = i * dt
        k1 = f(t, y)
        k2 = f(t + 0.5 * dt, y + 0.5 * dt * k1)
        k3 = f(t + 0.5 * dt, y + 0.5 * dt * k2)
        k4 = f(t + dt, y + dt * k3)
        y = y + (dt / 6.0) * (k1 + 2.0 * k2 + 2.0 * k3 + k4)
        if (i + 1) % sample_every == 0:
            ts[j], ys[j] = (i + 1) * dt, y
            j += 1
    return ts, ys


def reference_solution(f: Callable, y0, t_eval, method: str = "Radau", rtol: float = 1e-10, atol: float = 1e-13):
    """Adaptive, tight-tolerance solution for verifying RK4. Single case only."""
    sol = solve_ivp(f, (t_eval[0], t_eval[-1]), np.array(y0, dtype=float), method=method,
                    t_eval=t_eval, rtol=rtol, atol=atol)
    if not sol.success:
        raise RuntimeError(sol.message)
    return sol.t, sol.y.T


def stability_margin(jacobian: np.ndarray, dt: float) -> float:
    """RK4 stability limit divided by the largest |eigenvalue| * dt. Must be > 1; want >> 1."""
    lam = np.linalg.eigvals(jacobian)
    return RK4_STABILITY_LIMIT / (np.max(np.abs(lam)) * dt)
