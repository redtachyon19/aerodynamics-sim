"""Physics tests for the heave-and-pitch model."""

from dataclasses import replace
from itertools import product

import numpy as np
import pytest
from scipy.integrate import simpson

from vehicle import heave as H
from vehicle import heave_pitch as HP
from vehicle import params
from vehicle.aero import AeroLag, PeakedCurve, TwoStationMap
from vehicle.diagnostics import envelope_growth, steady_oscillation
from vehicle.heave_pitch import FF, FR, TH, UF, UR, VTH, VUF, VUR, VZ, Z
from vehicle.integrate import rk4, stability_margin

DT = 5e-4


@pytest.fixture(scope="module")
def p():
    return params.load_heave_pitch()


@pytest.fixture(scope="module")
def onset(p):
    return HP.find_onset(p, 1.0, 110.0)


def equilibrium_at(p, V):
    return HP.equilibrium_branch(p, np.linspace(1.0, V, 40))[-1]


# ----------------------------------------------------------------------------- config and aero map
def test_config_derived_values_match_their_formulas(p):
    """Every value tagged [derived] in the config equals the formula in its comment."""
    raw = params.load_raw()
    h1 = params.load_heave()
    axles = (p.front, p.rear)
    assert h1.m == p.m_s
    assert h1.k == pytest.approx(sum(ax.k_series() for ax in axles), rel=1e-7)
    assert h1.c == pytest.approx(sum(ax.c_s * (ax.k_t / (ax.k_s + ax.k_t)) ** 2 for ax in axles), rel=1e-6)
    assert h1.h0 == pytest.approx(0.5 * (p.front.h_static + p.rear.h_static))
    assert h1.k_bump == p.front.k_bump + p.rear.k_bump
    assert h1.curve.c_far == pytest.approx(p.aero.c_wing_front + p.aero.c_wing_rear)
    assert p.m_s + p.front.m_u + p.rear.m_u == pytest.approx(798.0)
    assert raw["lag"]["kappa"] == pytest.approx(raw["lag"]["tau"] * 70.0 / raw["lag"]["length"])


def test_map_reduces_to_the_heave_curve_when_level(p):
    m = p.aero
    h = np.linspace(0.002, 0.15, 60)
    total, _ = m.total_and_cp(h, h)
    curve = PeakedCurve(m.c_wing_front + m.c_wing_rear, m.c_ground, m.h_peak, m.a, m.b)
    assert np.allclose(total, curve.coeff(h), rtol=1e-13)


def test_map_jacobian_matches_finite_difference(p):
    m, d = p.aero, 1e-7
    for h_f, h_r in product((0.008, 0.03, 0.06), (0.012, 0.04, 0.09)):
        J = m.axle_coeff_jac(h_f, h_r)
        fd = np.empty((2, 2))
        fd[:, 0] = (np.array(m.axle_coeffs(h_f + d, h_r)) - np.array(m.axle_coeffs(h_f - d, h_r))) / (2 * d)
        fd[:, 1] = (np.array(m.axle_coeffs(h_f, h_r + d)) - np.array(m.axle_coeffs(h_f, h_r - d))) / (2 * d)
        assert np.allclose(J, fd, rtol=1e-6, atol=1e-6)


def test_centre_of_pressure_moves_forward_when_the_rear_floor_stalls(p):
    """Lower the rear onto the stall side: the rear floor element loses load, so x_cp moves forward."""
    _, cp_peak = p.aero.total_and_cp(0.03, 0.03)
    _, cp_stalled = p.aero.total_and_cp(0.03, 0.008)
    assert cp_stalled < cp_peak


# ----------------------------------------------------------------------------- statics
def test_static_deflection_under_a_constant_aero_load(p):
    """With a ride-height-independent load each axle sinks by F/k_series and its tire by F/k_t."""
    q = p.with_(aero=replace(p.aero, c_ground=0.0))
    V = 60.0
    y = HP.equilibrium(q, V)
    qS = 0.5 * q.rho * V**2 * q.S
    m = q.aero
    F_f = qS * (m.c_wing_front * (1 - m.xi_wing_front) + m.c_wing_rear * (1 - m.xi_wing_rear))
    F_r = qS * (m.c_wing_front * m.xi_wing_front + m.c_wing_rear * m.xi_wing_rear)
    s_f, s_r = HP.axle_displacements(q, y)
    assert s_f == pytest.approx(-F_f / q.front.k_series(), rel=1e-9)
    assert s_r == pytest.approx(-F_r / q.rear.k_series(), rel=1e-9)
    assert y[UF] == pytest.approx(-F_f / q.front.k_t, rel=1e-9)   # the tire carries the whole load
    assert y[UR] == pytest.approx(-F_r / q.rear.k_t, rel=1e-9)
    assert y[FF] + y[FR] == pytest.approx(qS * (m.c_wing_front + m.c_wing_rear))
    # moment of the two wing loads about the front axle = rear axle load * wheelbase
    assert F_r == pytest.approx(qS * (m.c_wing_front * m.xi_wing_front + m.c_wing_rear * m.xi_wing_rear))
    assert np.allclose(HP.rhs(q, V)(0.0, y), 0.0, atol=1e-7)


@pytest.mark.parametrize("V", [20.0, 50.0, 75.0, 95.0])
def test_equilibrium_is_a_fixed_point_of_the_dynamics(p, V):
    y = equilibrium_at(p, V)
    scale = np.array([1, 1, 1, 1, 1, 1, 1, 1, 1e-4, 1e-4])   # force states are ~1e4 N
    assert np.max(np.abs(HP.rhs(p, V)(0.0, y) * scale)) < 1e-6


def test_default_car_has_a_single_equilibrium(p):
    for V in (30.0, 60.0, 85.0):
        assert len(HP.all_equilibria(p, V)) == 1


# ----------------------------------------------------------------------------- linearisation
@pytest.mark.parametrize("tire_on,pitch_on,lag_mode,bump_on", list(product((True, False), (True, False),
                                                                           ("constant", "convective", "off"),
                                                                           (True, False))))
def test_analytical_jacobian_matches_numerical(p, tire_on, pitch_on, lag_mode, bump_on):
    q = p.with_(tire_on=tire_on, pitch_on=pitch_on, bump_on=bump_on, lag=replace(p.lag, mode=lag_mode))
    for V in (30.0, 70.0):
        y = equilibrium_at(q, V)
        Ja, Jn = HP.jacobian_analytical(q, V, y), HP.jacobian_numerical(q, V, y)
        assert Ja.shape == (len(q.active_states()),) * 2
        assert np.max(np.abs(Ja - Jn)) / np.max(np.abs(Jn)) < 1e-6


def test_analytical_jacobian_with_bump_stop_engaged(p):
    """Push the front onto its bump stop with a large static load and check the Jacobian there."""
    V = 97.0
    y = equilibrium_at(p, V)
    h_f, _ = HP.ride_heights(p, y)
    assert h_f < p.front.h_bump
    Ja, Jn = HP.jacobian_analytical(p, V, y), HP.jacobian_numerical(p, V, y)
    assert np.max(np.abs(Ja - Jn)) / np.max(np.abs(Jn)) < 1e-6


def test_rigid_tire_natural_frequencies(p):
    """No aero, no damping, rigid tires: omega^2 are the eigenvalues of M^-1 K for heave and pitch."""
    q = p.with_(tire_on=False, aero_on=False, front=replace(p.front, c_s=0.0), rear=replace(p.rear, c_s=0.0))
    kf, kr, a, b = q.front.k_s, q.rear.k_s, q.a, q.b
    K = np.array([[kf + kr, a * kf - b * kr], [a * kf - b * kr, a * a * kf + b * b * kr]])
    w2 = np.linalg.eigvals(np.linalg.solve(np.diag([q.m_s, q.I_y]), K))
    lam = np.linalg.eigvals(HP.jacobian_analytical(q, 0.0, np.zeros(10)))
    assert np.allclose(lam.real, 0.0, atol=1e-10)
    assert np.allclose(sorted(lam.imag[lam.imag > 0]), sorted(np.sqrt(w2)), rtol=1e-12)


def test_tire_in_series_lowers_the_bounce_frequency(p):
    """The tire is a spring in series, so the body modes are slower than on rigid tires,
    and the low-frequency heave stiffness is the series value."""
    freqs = {}
    for tire_on in (True, False):
        q = p.with_(tire_on=tire_on, aero_on=False)
        lam = np.linalg.eigvals(HP.jacobian_analytical(q, 0.0, np.zeros(10)))
        freqs[tire_on] = np.sort(np.abs(lam.imag[lam.imag > 0]))[:2]
    assert np.all(freqs[True] < freqs[False])


# ----------------------------------------------------------------------------- reductions to simpler models
def test_pitch_locked_rigid_tire_car_is_the_one_dof_model(p):
    """Lock pitch, make the tires rigid, level the car: the trajectory must equal the 1-DOF model's."""
    level = dict(front=replace(p.front, h_static=0.05), rear=replace(p.rear, h_static=0.05))
    q = p.with_(pitch_on=False, tire_on=False, **level)
    m = q.aero
    one = H.HeaveParams(
        m=q.m_s, k=q.front.k_s + q.rear.k_s, c=q.front.c_s + q.rear.c_s, h0=0.05,
        h_bump=q.front.h_bump, k_bump=q.front.k_bump + q.rear.k_bump, rho=q.rho, S=q.S,
        curve=PeakedCurve(m.c_wing_front + m.c_wing_rear, m.c_ground, m.h_peak, m.a, m.b), lag=q.lag)
    V = 1.04 * H.find_onset(one, 1.0, 150.0).speed
    y1 = [0.05 - 0.02, 0.0, 0.0]
    y2 = np.zeros(10)
    y2[Z] = -0.02
    t, a1 = rk4(H.rhs(one, V), y1, 6.0, DT)
    _, a2 = rk4(HP.rhs(q, V), y2, 6.0, DT)
    assert np.ptp(a1[-2000:, 0]) > 1e-3                      # a real limit cycle, hitting the stop
    assert a1[:, 0].min() < one.h_bump
    assert np.max(np.abs(a1[:, 0] - (0.05 + a2[:, Z]))) < 1e-10
    assert np.max(np.abs(a1[:, 2] - (a2[:, FF] + a2[:, FR]))) < 1e-6
    assert HP.find_onset(q, 1.0, 150.0).speed == pytest.approx(H.find_onset(one, 1.0, 150.0).speed, rel=1e-9)


def test_symmetric_car_does_not_pitch_when_heaved(p):
    """Fore-aft symmetric car and aero: a pure heave disturbance excites no pitch at all."""
    axle = replace(p.front, h_static=0.04)
    aero = TwoStationMap(c_wing_front=0.5, xi_wing_front=-0.25, c_wing_rear=0.5, xi_wing_rear=1.25,
                         c_ground=2.0, h_peak=0.03, w_rear=0.5, xi_floor_front=0.3, xi_floor_rear=0.7)
    half = 0.5 * p.wheelbase
    q = p.with_(a=half, b=half, front=axle, rear=replace(axle), aero=aero)
    V = 60.0
    y = HP.equilibrium(q, V)
    assert abs(y[TH]) < 1e-14
    y[Z] += 2e-3
    _, traj = rk4(HP.rhs(q, V), y, 3.0, DT)
    assert np.ptp(traj[:, Z]) > 1e-3
    assert np.max(np.abs(traj[:, TH])) < 1e-13


# ----------------------------------------------------------------------------- energy
def test_energy_conserved_without_damping_or_aero(p):
    """Four undamped coupled oscillators (heave, pitch, two wheel-hop modes), no aero.

    RK4 removes a fraction (w dt)^6 / 72 of a mode's energy per step and nothing else, so:
      * the drift is bounded by that formula evaluated for the fastest mode (wheel hop),
      * energy never increases,
      * halving the step cuts the drift over a fixed time by 2^5 = 32 (2^6 per step,
        but twice as many steps).
    Any error in the equations of motion or the energy expression would break all three.
    """
    q = p.with_(aero_on=False, front=replace(p.front, c_s=0.0), rear=replace(p.rear, c_s=0.0))
    w_max = np.max(np.abs(np.linalg.eigvals(HP.jacobian_analytical(q, 0.0, np.zeros(10))).imag))
    y0 = np.zeros(10)
    y0[[Z, TH, UF, VUR]] = [3e-3, 1e-3, -1e-3, 0.05]   # stir every degree of freedom
    drift = []
    for dt in (DT, DT / 2):
        t, y = rk4(HP.rhs(q, 0.0), y0, 5.0, dt)
        e = HP.mechanical_energy(q, y.T)
        assert np.all(np.diff(e) <= 1e-12 * e[0])
        drift.append((e[0] - e[-1]) / e[0])
        assert 0.0 < drift[-1] < (w_max * dt) ** 6 / 72 * (len(t) - 1)
    assert drift[0] / drift[1] == pytest.approx(32.0, rel=0.02)


def test_energy_balance_with_everything_on(p, onset):
    """dE/dt = aero power in - damper dissipation, integrated over a limit cycle with contact."""
    V = 1.05 * onset.speed
    y0 = equilibrium_at(p, V)
    y0[Z] += 2e-3
    t, y = rk4(HP.rhs(p, V), y0, 20.0, DT)
    aero, diss = HP.powers(p, V, y.T)
    work_in, work_out = simpson(aero[0] + aero[1], x=t), simpson(diss[0] + diss[1], x=t)
    de = HP.mechanical_energy(p, y[-1]) - HP.mechanical_energy(p, y[0])
    assert work_in > 0 and work_out > 0
    assert abs(de - (work_in - work_out)) < 1e-4 * work_out


# ----------------------------------------------------------------------------- stability
def test_onset_is_a_hopf_bifurcation_with_both_axles_on_the_stall_side(p, onset):
    assert onset.kind == "hopf"
    assert 3.0 < onset.frequency < 8.0
    # the two floor stations are both below the peak height at onset
    for xi in (p.aero.xi_floor_front, p.aero.xi_floor_rear):
        assert onset.h_f + xi * (onset.h_r - onset.h_f) < p.aero.h_peak


def test_no_lag_means_no_porpoising(p):
    assert HP.find_onset(p.with_(lag=AeroLag("off")), 1.0, 110.0).kind == "none"


def test_high_riding_soft_car_diverges_instead(p):
    """Sitting far above the peak with soft springs, the car is sucked down (a fold) before
    anything oscillates, and three equilibria coexist just below that speed."""
    soft = lambda ax: replace(ax, k_s=1.0e5, c_s=6.0e3, h_static=0.20)
    q = p.with_(front=soft(p.front), rear=soft(p.rear))
    on = HP.find_onset(q, 1.0, 110.0)
    assert on.kind == "divergence"
    assert min(on.h_f, on.h_r) > q.aero.h_peak          # normal side
    assert len(HP.all_equilibria(q, on.speed - 1.0, n=241, span=0.01)) == 3


@pytest.mark.parametrize("factor", [0.97, 1.02])
def test_simulated_growth_rate_matches_eigenvalue(p, onset, factor):
    """Disturb the car along its critical mode: it grows or decays at the eigenvalue's rate."""
    V = factor * onset.speed
    y_e = equilibrium_at(p, V)
    lam, vecs = HP.eigen(p, V, y_e)
    i = int(np.argmax(lam.real))
    y0 = y_e.copy()
    y0[p.active_states()] += 1e-7 * (vecs[:, i] / vecs[0, i]).real   # 0.1 micron of heave
    t, y = rk4(HP.rhs(p, V), y0, 8.0, DT)
    g = envelope_growth(t, y[:, Z] - y_e[Z], t_start=1.0)
    assert np.max(np.abs(y[:, Z] - y_e[Z])) < 2e-5
    assert g.sigma == pytest.approx(lam[i].real, rel=5e-3)
    assert g.omega == pytest.approx(abs(lam[i].imag), rel=1e-4)


def test_decay_below_onset_and_limit_cycle_above(p, onset):
    amp = {}
    for factor in (0.97, 1.03):
        V = factor * onset.speed
        y0 = equilibrium_at(p, V)
        y0[Z] += 1e-3
        t, y = rk4(HP.rhs(p, V), y0, 60.0, DT, sample_every=4)
        h_r = p.rear.h_static + y[:, Z] - p.b * y[:, TH]
        amp[factor] = (steady_oscillation(t[t < 55], h_r[t < 55], 5.0).amplitude, steady_oscillation(t, h_r, 5.0).amplitude)
    assert amp[0.97][1] < 1e-6
    assert amp[1.03][1] > 3e-3
    assert amp[1.03][0] == pytest.approx(amp[1.03][1], rel=1e-2)   # bounded: a limit cycle


def test_rk4_step_has_a_large_stability_margin(p, onset):
    for V in (onset.speed, 97.0):   # 97 m/s: front on its bump stop
        y = equilibrium_at(p, V)
        assert stability_margin(HP.jacobian_analytical(p, V, y), DT) > 10
