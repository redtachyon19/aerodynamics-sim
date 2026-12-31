"""Physics tests for the 1-DOF heave model. Each test states the physical claim it checks."""

import numpy as np
import pytest
from scipy.integrate import simpson
from scipy.optimize import brentq, root

from vehicle import heave as H
from vehicle import params
from vehicle.aero import AeroLag, PeakedCurve
from vehicle.diagnostics import envelope_growth, steady_oscillation, upward_crossings
from vehicle.integrate import reference_solution, rk4, stability_margin

DT = 5e-4


@pytest.fixture(scope="module")
def p():
    return params.load_heave()


@pytest.fixture(scope="module")
def onset(p):
    return H.find_onset(p, 1.0, 110.0)


# ----------------------------------------------------------------------------- aero map
@pytest.mark.parametrize("a,b", [(1.0, 1.0), (2.0, 1.0), (1.0, 0.5), (1.5, 2.0)])
def test_curve_has_its_peak_where_it_says(a, b):
    """C(h) peaks at h_peak with value c_far + c_ground, for any shape parameters."""
    c = PeakedCurve(c_far=1.0, c_ground=2.0, h_peak=0.03, a=a, b=b)
    h = np.linspace(1e-4, 0.3, 200001)
    assert abs(h[np.argmax(c.coeff(h))] - 0.03) < 2e-6
    assert c.coeff(0.03) == pytest.approx(3.0)
    assert abs(c.dcoeff_dh(0.03)) < 1e-12
    assert np.all(c.dcoeff_dh(h[h < 0.0299]) > 0)   # stall side: lower means less downforce
    assert np.all(c.dcoeff_dh(h[h > 0.0301]) < 0)   # normal side: lower means more downforce


@pytest.mark.parametrize("a,b", [(1.0, 1.0), (2.0, 1.0), (1.0, 0.5)])
def test_curve_derivative_matches_finite_difference(a, b):
    c = PeakedCurve(1.0, 2.0, 0.03, a, b)
    h = np.linspace(0.002, 0.2, 50)
    fd = (c.coeff(h + 1e-7) - c.coeff(h - 1e-7)) / 2e-7
    assert np.allclose(c.dcoeff_dh(h), fd, rtol=1e-6, atol=1e-6)


def test_convective_lag_is_floor_lengths_over_speed():
    lag = AeroLag(mode="convective", kappa=0.6, length=3.5)
    assert lag.time_constant(70.0) == pytest.approx(0.03)
    assert lag.time_constant(35.0) == pytest.approx(0.06)
    assert AeroLag(mode="off").time_constant(50.0) == 0.0


# ----------------------------------------------------------------------------- free oscillator
def test_natural_frequency_is_sqrt_k_over_m(p):
    """No aero, no damping: eigenvalues are +-i sqrt(k/m), and the simulated period agrees."""
    q = p.with_(aero_on=False, c=0.0)
    lam = H.eigenvalues(q, q.h0, 50.0)
    assert np.allclose(sorted(lam.imag), [-np.sqrt(q.k / q.m), np.sqrt(q.k / q.m)], rtol=1e-12)
    assert np.allclose(lam.real, 0.0, atol=1e-12)
    t, y = rk4(H.rhs(q, 50.0), [q.h0 + 1e-3, 0.0, 0.0], 5.0, DT)
    period = np.mean(np.diff(upward_crossings(t, y[:, 0] - q.h0)))
    assert period == pytest.approx(2 * np.pi / np.sqrt(q.k / q.m), rel=1e-6)


def test_damped_oscillator_eigenvalues(p):
    q = p.with_(aero_on=False)
    lam = H.eigenvalues(q, q.h0, 50.0)
    wn, z = q.omega_n, q.zeta
    assert np.allclose(lam.real, -z * wn, rtol=1e-12)
    assert np.allclose(np.abs(lam.imag), wn * np.sqrt(1 - z**2), rtol=1e-12)


def test_energy_conserved_without_damping_or_aero(p):
    """Spring-mass with no damper and no aero: mechanical energy stays put.

    "Stays put" has a precise meaning for RK4: on a harmonic oscillator its amplification
    factor per step is 1 - (w dt)^6 / 144, so energy decays by (w dt)^6 / 72 per step and
    by nothing else. The drift must be that small AND match that formula, which checks
    the model and the integrator together.
    """
    q = p.with_(aero_on=False, c=0.0)
    t, y = rk4(H.rhs(q, 0.0), [q.h0 + 5e-3, 0.0, 0.0], 10.0, DT)
    e = H.mechanical_energy(q, y.T)
    drift = (e[0] - e[-1]) / e[0]
    expected = (q.omega_n * DT) ** 6 / 72 * (len(t) - 1)
    assert drift == pytest.approx(expected, rel=0.02)
    assert drift < 1e-8
    assert np.all(np.diff(e) <= 1e-13 * e[0])   # monotone: numerical dissipation only


def test_energy_conserved_through_bump_stop_contact(p):
    """Same, with a kick big enough to hit the bump stop repeatedly (an elastic contact).

    The contact is a kink in the force (stiffness jumps 13-fold), so RK4 drops to about
    second order at the instant of contact and energy is no longer conserved to round-off.
    Measured: ~2e-5 of the energy per contact at dt = 0.5 ms. That is thousands of times
    less than the suspension damper removes per cycle, so it cannot create or hide a limit
    cycle; this test pins the size of the error and that it shrinks with the step.
    """
    q = p.with_(aero_on=False, c=0.0)
    y0 = [q.h0, -2.0, 0.0]   # 2 m/s downward: far more violent than any porpoising cycle
    per_contact = []
    for dt in (DT, DT / 8):
        t, y = rk4(H.rhs(q, 0.0), y0, 5.0, dt)
        contacts = np.sum((y[:-1, 0] >= q.h_bump) & (y[1:, 0] < q.h_bump))
        assert contacts > 20
        e = H.mechanical_energy(q, y.T)
        per_contact.append(np.max(np.abs(e - e[0])) / e[0] / contacts)
    assert per_contact[0] < 5e-5
    assert per_contact[1] < per_contact[0] / 20


def test_energy_balance_with_everything_on(p, onset):
    """dE/dt = aero power in - damper dissipation, integrated over a violent limit cycle."""
    V = 1.05 * onset.speed
    e0 = H.equilibrium_near(p, V, onset.h_e)
    t, y = rk4(H.rhs(p, V), [e0.h + 2e-3, 0.0, float(H.f_qs(p, e0.h, V))], 20.0, DT)
    p_in, p_out = H.powers(p, V, y.T)
    work_in, work_out = simpson(p_in, x=t), simpson(p_out, x=t)
    de = H.mechanical_energy(p, y[-1]) - H.mechanical_energy(p, y[0])
    assert work_in > 0 and work_out > 0
    assert abs(de - (work_in - work_out)) < 1e-4 * work_out


# ----------------------------------------------------------------------------- equilibrium
def test_equilibrium_at_rest_is_static_ride_height(p):
    assert H.equilibria(p, 0.0)[0].h == p.h0


def test_equilibria_have_zero_residual_and_fall_with_speed(p):
    speeds = np.linspace(5.0, 100.0, 60)
    h, count, jumped = H.primary_branch(p, speeds)
    assert np.all(np.abs(H.static_residual(p, h, speeds)) < 1e-6)
    assert np.all(np.diff(h) < 0)        # more speed, more downforce, lower car
    assert np.all(count == 1) and not jumped.any()   # this parameter set has no fold


def high_car(p, k=1.0e5):
    """A car that sits high above the downforce peak at rest, so its equilibrium folds."""
    return p.with_(k=k, c=2.0 * 0.3 * np.sqrt(k * p.m), h0=0.20)


def test_fold_is_detected_and_matches_the_tangency_condition(p):
    """The negative aero stiffness beats the spring and the car snaps down.

    At a fold the residual and its slope vanish together (R = 0 and dR/dh = 0, i.e.
    K + G = 0). Solve those two equations directly and compare with the scan.
    """
    q = high_car(p)
    folds = H.fold_speeds(q, 5.0, 100.0)
    assert len(folds) == 2   # three equilibria exist between the two folds

    def tangency(x):
        h, V = x
        return [float(H.static_residual(q, h, V)) / 1e4, float(H.k_total(q, h) + H.dfqs_dh(q, h, V)) / 1e5]

    exact = []
    for h_guess, v_guess in ((0.05, folds[0]), (0.10, folds[1])):
        sol = root(tangency, [h_guess, v_guess], tol=1e-13)
        assert np.max(np.abs(sol.fun)) < 1e-9
        exact.append(sol.x[1])
    assert np.allclose(folds, exact, rtol=1e-6)
    eqs = H.equilibria(q, 0.5 * (folds[0] + folds[1]))
    assert [e.statically_stable for e in eqs] == [True, False, True]


def test_fold_is_reported_as_divergence(p):
    q = high_car(p)
    on = H.find_onset(q, 1.0, 100.0)
    assert on.kind == "divergence"
    assert on.speed == pytest.approx(max(H.fold_speeds(q, 5.0, 100.0)), rel=1e-5)
    # The equilibrium there is on the normal side: divergence is the normal-side failure.
    assert on.h_e > q.curve.h_peak


@pytest.mark.parametrize("k", [5.0e4, 1.0e5, 4.0e5])
def test_whether_a_fold_exists_does_not_depend_on_the_spring(p, k):
    """Divide the divergence condition k < -q S C' by the equilibrium k (h0 - h) = q S C:

        -C'(h) (h0 - h) / C(h) > 1

    Stiffness and speed cancel. Whether the car can snap down is decided by the map shape
    and the static ride height alone; the spring only sets the speed at which it happens,
    which scales as sqrt(k).
    """
    v_max = 150.0 * np.sqrt(k / 1.0e5)
    for h0, expect_fold in ((0.15, False), (0.18, True)):
        q = p.with_(k=k, h0=h0)
        index = H.divergence_index(q, np.linspace(q.curve.h_peak, h0, 4000)).max()
        assert (index > 1.0) == expect_fold
        assert (len(H.fold_speeds(q, 5.0, v_max)) > 0) == expect_fold
    f_ref = H.fold_speeds(p.with_(k=1.0e5, h0=0.18), 5.0, 150.0)
    f_k = H.fold_speeds(p.with_(k=k, h0=0.18), 5.0, v_max)
    assert np.allclose(f_k, np.array(f_ref) * np.sqrt(k / 1.0e5), rtol=1e-5)


# ----------------------------------------------------------------------------- linear stability
def test_routh_hurwitz_formula_against_polynomial_roots():
    """G_c = c (1/tau + c/m + K tau/m) is exactly where the cubic's roots cross the axis."""
    rng = np.random.default_rng(0)
    for _ in range(500):
        m, k = rng.uniform(300, 1000), rng.uniform(5e4, 8e5)
        c = 2 * rng.uniform(0.02, 0.8) * np.sqrt(k * m)
        tau = rng.uniform(0.002, 0.3)
        g_c = c * (1 / tau + c / m + k * tau / m)
        max_re = lambda G: np.roots([m * tau, m + c * tau, c + k * tau, k + G]).real.max()
        assert max_re(0.999 * g_c) < 0 < max_re(1.001 * g_c)      # Hopf boundary
        assert max_re(-0.999 * k) < 0 < max_re(-1.001 * k)        # divergence boundary
        w = np.abs(np.roots([m * tau, m + c * tau, c + k * tau, k + g_c]).imag).max()
        assert w**2 == pytest.approx((c + k * tau) / (m * tau), rel=1e-9)


def test_energy_balance_at_the_flutter_frequency_is_the_routh_hurwitz_condition():
    """Two derivations, one answer.

    Energy argument: a neutral oscillation needs aero work in = damper work out per cycle,
        pi G A^2 w tau / (1 + w^2 tau^2) = pi c w A^2   =>   G = c (1 + w^2 tau^2) / tau.
    Evaluated at the true flutter frequency w^2 = (c + K tau) / (m tau), this is exactly
    the Routh-Hurwitz threshold G_c = c (1/tau + c/m + K tau/m), with no approximation.
    """
    rng = np.random.default_rng(1)
    for _ in range(200):
        m, k = rng.uniform(300, 1000), rng.uniform(5e4, 8e5)
        c = 2 * rng.uniform(0.02, 0.8) * np.sqrt(k * m)
        tau = rng.uniform(0.002, 0.3)
        w2 = (c + k * tau) / (m * tau)
        assert c * (1 + w2 * tau**2) / tau == pytest.approx(c * (1 / tau + c / m + k * tau / m), rel=1e-13)


def test_jacobian_matches_characteristic_polynomial(p):
    h_e, V = 0.02, 80.0
    rh = H.routh_hurwitz(p, h_e, V)
    poly = np.roots([p.m * rh.tau, p.m + p.c * rh.tau, p.c + rh.K * rh.tau, rh.K + rh.G])
    lam = H.eigenvalues(p, h_e, V)
    assert np.allclose(np.sort_complex(poly), np.sort_complex(lam), rtol=1e-9)


@pytest.mark.parametrize("lag", [
    AeroLag("constant", tau=0.03), AeroLag("constant", tau=0.015), AeroLag("constant", tau=0.08),
    AeroLag("convective", kappa=0.6, length=3.5), AeroLag("convective", kappa=1.0, length=3.5),
])
def test_routh_hurwitz_onset_equals_eigenvalue_onset(p, lag):
    """The speed where G = G_c (closed form) is the speed where the eigenvalues cross."""
    q = p.with_(lag=lag)
    by_eig = H.find_onset(q, 1.0, 130.0, method="eigenvalues")
    by_rh = H.find_onset(q, 1.0, 130.0, method="routh")
    assert by_eig.kind == by_rh.kind == "hopf"
    assert by_eig.speed == pytest.approx(by_rh.speed, rel=1e-9)

    # Third, fully independent route: solve G(V) = G_c(V) here, without find_onset.
    def margin(V):
        h_e = H.equilibria(q, V)[0].h
        tau = float(q.lag.time_constant(V))
        g = 0.5 * q.rho * V**2 * q.S * q.curve.dcoeff_dh(h_e)
        return q.c * (1 / tau + q.c / q.m + q.k * tau / q.m) - g

    assert brentq(margin, 30.0, 130.0, xtol=1e-11) == pytest.approx(by_eig.speed, rel=1e-8)
    # and the onset frequency is the closed-form one
    tau = float(q.lag.time_constant(by_eig.speed))
    assert by_eig.frequency * 2 * np.pi == pytest.approx(H.hopf_frequency(q, q.k, tau), rel=1e-7)


def test_onset_is_on_the_stall_side(p, onset):
    assert onset.kind == "hopf"
    assert onset.h_e < p.curve.h_peak
    assert H.routh_hurwitz(p, onset.h_e, onset.speed).side == "stall"


def test_no_lag_means_no_porpoising(p):
    """Without lag the stall side is just extra stiffness: stable at every speed."""
    q = p.with_(lag=AeroLag("off"))
    assert H.find_onset(q, 1.0, 150.0).kind == "none"
    speeds = np.linspace(5.0, 150.0, 80)
    h, _, _ = H.primary_branch(q, speeds)
    assert all(H.eigenvalues(q, float(hi), float(v)).real.max() < 0 for hi, v in zip(h, speeds))


def test_lag_adds_damping_on_normal_side_and_removes_it_on_stall_side(p):
    """For small tau the lagged force is G (dh - tau dh'), so the damper becomes c - G tau.

    Normal side (G < 0): more damping. Stall side (G > 0): less. The decay rate of the
    oscillatory pair is -c_eff / 2m to first order in tau.
    """
    q = p.with_(lag=AeroLag("constant", tau=0.002))
    q_off = p.with_(lag=AeroLag("off"))
    for V, expect in ((45.0, "normal"), (75.0, "stall")):
        h_e = H.equilibria(q, V)[0].h
        rh = H.routh_hurwitz(q, h_e, V)
        assert rh.side == expect
        osc = lambda lam: lam[np.argmax(lam.imag)].real
        shift = osc(H.eigenvalues(q, h_e, V)) - osc(H.eigenvalues(q_off, h_e, V))
        assert shift == pytest.approx(rh.G * rh.tau / (2 * q.m), rel=0.05)
        assert (shift < 0) if expect == "normal" else (shift > 0)


def test_energy_per_cycle_formula(p):
    """Work done on the car per cycle by a lagged force is pi G A^2 w tau / (1 + w^2 tau^2).

    Drive the lag equation with a prescribed small sinusoidal ride height and integrate
    -F h' over one cycle once the transient has gone. Positive on the stall side,
    negative on the normal side.
    """
    V, A, w, tau = 80.0, 2e-5, 30.0, 0.03
    for h_e in (0.045, 0.018):   # normal side, stall side
        G = float(H.dfqs_dh(p, h_e, V))
        f = lambda t, y: np.array([(float(H.f_qs(p, h_e + A * np.sin(w * t), V)) - y[0]) / tau])
        n_per = 2000
        t, y = rk4(f, [float(H.f_qs(p, h_e, V))], 12 * 2 * np.pi / w, 2 * np.pi / w / n_per)
        last = slice(-n_per - 1, None)
        work = simpson(-y[last, 0] * A * w * np.cos(w * t[last]), x=t[last])
        assert work == pytest.approx(np.pi * G * A**2 * w * tau / (1 + (w * tau) ** 2), rel=2e-3)
        assert np.sign(work) == np.sign(G)


# ----------------------------------------------------------------------------- nonlinear simulation
@pytest.mark.parametrize("factor", [0.97, 1.03])
def test_simulated_growth_rate_matches_eigenvalue(p, onset, factor):
    """A tiny disturbance grows or decays at exactly the rate the linearisation predicts."""
    V = factor * onset.speed
    e = H.equilibrium_near(p, V, onset.h_e)
    lam = H.eigenvalues(p, e.h, V)
    crit = lam[np.argmax(lam.real)]
    t, y = rk4(H.rhs(p, V), [e.h + 1e-7, 0.0, float(H.f_qs(p, e.h, V))], 8.0, DT)
    g = envelope_growth(t, y[:, 0] - e.h, t_start=1.0)
    assert np.max(np.abs(y[:, 0] - e.h)) < 2e-5     # stayed in the linear regime
    assert g.sigma == pytest.approx(crit.real, rel=2e-3)
    assert g.omega == pytest.approx(abs(crit.imag), rel=1e-4)
    assert np.sign(g.sigma) == np.sign(factor - 1.0)


def test_disturbance_decays_below_onset_and_becomes_a_limit_cycle_above(p, onset):
    results = {}
    for factor in (0.97, 1.03):
        V = factor * onset.speed
        e = H.equilibrium_near(p, V, onset.h_e)
        t, y = rk4(H.rhs(p, V), [e.h + 1e-3, 0.0, float(H.f_qs(p, e.h, V))], 60.0, DT, sample_every=4)
        early = steady_oscillation(t[t < 55.0], y[t < 55.0, 0], 5.0)
        late = steady_oscillation(t, y[:, 0], 5.0)
        results[factor] = (early, late)
    below, above = results[0.97][1], results[1.03][1]
    assert below.amplitude < 1e-6                 # settled
    assert above.amplitude > 5e-3                 # bouncing by several millimetres
    # a limit cycle, not unbounded growth: amplitude has stopped changing
    assert results[1.03][0].amplitude == pytest.approx(above.amplitude, rel=1e-3)


# ----------------------------------------------------------------------------- numerics
def test_rk4_is_fourth_order_on_the_smooth_problem(p, onset):
    """Halving the step divides the trajectory error by 2^4 = 16."""
    V = 0.9 * onset.speed
    e = H.equilibria(p, V)[0]
    y0 = [e.h + 1e-3, 0.0, float(H.f_qs(p, e.h, V))]   # stays clear of the bump stop
    f = H.rhs(p, V)
    t_ref = np.linspace(0.0, 1.0, 126)
    _, y_ref = reference_solution(f, y0, t_ref, method="DOP853", rtol=1e-13, atol=1e-16)
    err = []
    for dt in (8e-3, 4e-3, 2e-3, 1e-3):
        _, y = rk4(f, y0, 1.0, dt, sample_every=int(round(8e-3 / dt)))
        err.append(np.max(np.abs(y[:, 0] - y_ref[:, 0])))
    ratios = np.array(err[:-1]) / np.array(err[1:])
    assert np.all((15.0 < ratios) & (ratios < 17.0))


def test_rk4_agrees_with_stiff_reference_through_contact(p, onset):
    """Production RK4 against an implicit adaptive solver, on a limit cycle hitting the stop."""
    V = 1.05 * onset.speed
    e = H.equilibrium_near(p, V, onset.h_e)
    y0 = [e.h + 5e-3, 0.0, float(H.f_qs(p, e.h, V))]
    f = H.rhs(p, V)
    t, y = rk4(f, y0, 3.0, DT)
    assert y[:, 0].min() < p.h_bump
    _, y_ref = reference_solution(f, y0, t, method="Radau", rtol=1e-10, atol=1e-13)
    assert np.max(np.abs(y[:, 0] - y_ref[:, 0])) < 1e-6   # under a micron over 3 s


def test_rk4_step_has_a_large_stability_margin(p, onset):
    for h_e in (onset.h_e, 0.003):   # normal running, and on the bump stop
        assert stability_margin(H.jacobian(p, h_e, onset.speed), DT) > 20


def test_batch_integration_equals_individual_runs(p, onset):
    speeds = onset.speed * np.array([0.95, 1.0, 1.05])
    h_e = np.array([H.equilibrium_near(p, float(v), onset.h_e).h for v in speeds])
    y0 = np.array([h_e + 1e-3, np.zeros(3), H.f_qs(p, h_e, speeds)])
    _, yb = rk4(H.rhs(p, speeds), y0, 2.0, DT)
    for i, v in enumerate(speeds):
        _, yi = rk4(H.rhs(p, float(v)), y0[:, i], 2.0, DT)
        assert np.array_equal(yb[:, :, i], yi)
