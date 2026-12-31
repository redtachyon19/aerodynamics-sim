"""Phase 1 experiments: stability analysis and nonlinear simulation with the ASSUMED aero map.

    uv run python -m analysis.phase1

Writes figures to writeup/figures/phase1/ and every reported number to
analysis/out/phase1_results.json. Nothing here is tuned after the fact: parameters come
from config/eras/illustrative.toml, and that file says which values were chosen on purpose.

The aero map is illustrative. These results demonstrate the mechanism and test the
machinery; they are not predictions for any real car.
"""

import json
import time
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np

from analysis import style as S
from vehicle import heave as H
from vehicle import heave_pitch as HP
from vehicle import params
from vehicle.aero import AeroLag
from vehicle.diagnostics import cycle_integrals, envelope_growth, steady_oscillation, upward_crossings
from vehicle.integrate import rk4, stability_margin

ROOT = Path(__file__).resolve().parent.parent
FIG = ROOT / "writeup" / "figures" / "phase1"
OUT = ROOT / "analysis" / "out" / "phase1_results.json"
DT = 5e-4
KMH = 3.6
V_MAX = 400.0 / KMH


def kick_state(p, V, h_e, dh):
    """1-DOF state at equilibrium with the ride height displaced by dh."""
    return np.array([h_e + dh, 0.0 * np.asarray(h_e), H.f_qs(p, h_e, V)], dtype=float)


# ----------------------------------------------------------------------------- 1. the mechanism
def fig_mechanism(p, onset, res):
    fig, ax = plt.subplots(figsize=(8.2, 4.7), layout="constrained")
    h = np.linspace(0.0, 0.075, 600)
    ax.axvspan(0, p.curve.h_peak * 1e3, color=S.ORANGE, alpha=0.08, lw=0)
    ax.plot(h * 1e3, (p.k * (p.h0 - h) + H.f_bump(p, h)) / 1e3, color=S.TEXT, lw=1.6, zorder=3)
    speeds = [150.0, 220.0, onset.speed * KMH, 340.0]
    for V_kmh, col in zip(speeds, S.RAMP):
        V = V_kmh / KMH
        ax.plot(h * 1e3, H.f_qs(p, h, V) / 1e3, color=col, zorder=4)
        e = H.equilibria(p, V)[0]
        S.dot(ax, e.h * 1e3, H.f_qs(p, e.h, V) / 1e3, col)
        tag = f"{V_kmh:.0f} km/h" + (" (onset)" if V_kmh == speeds[2] else "")
        ax.annotate(tag, (75, H.f_qs(p, 0.075, V) / 1e3), xytext=(5, 0), textcoords="offset points",
                    va="center", color=S.TEXT2, fontsize=9.5, annotation_clip=False)
    ax.set_xlim(0, 75)
    ax.set_ylim(0, 27)
    ax.text(51.5, 1.3, "spring load line: what the suspension holds up", color=S.TEXT2, fontsize=9.5, va="center")
    ax.text(p.curve.h_peak * 1e3 / 2, 25.6, "stall side", ha="center", color=S.TEXT2, fontsize=9.5)
    ax.text(p.curve.h_peak * 1e3 + 2, 25.6, "normal side", ha="left", color=S.TEXT2, fontsize=9.5)
    ax.set_ylabel("force (kN)")
    ax.set_title("More speed slides the equilibrium down the downforce curve and past its peak")
    ax.set_xlabel("ride height (mm)\n\nCurves: assumed quasi-steady downforce at four speeds. Dots: equilibrium at each speed. "
                  "Illustrative aero map, not real car data.", fontsize=9.5)
    S.save(fig, FIG / "01_mechanism.png")
    res["mechanism"] = {f"{v:.0f}_kmh_equilibrium_mm": H.equilibria(p, v / KMH)[0].h * 1e3 for v in speeds}


# ----------------------------------------------------------------------------- 2. eigenvalues
def fig_eigenvalues(p1, p2, on1, on2, res):
    speeds = np.linspace(50.0, 345.0, 119) / KMH
    h1, _, _ = H.primary_branch(p1, speeds)
    lam1 = np.array([H.eigenvalues(p1, float(h), float(v)) for h, v in zip(h1, speeds)])
    branch2 = HP.equilibrium_branch(p2, speeds)
    lam2 = [np.linalg.eigvals(HP.jacobian_analytical(p2, float(v), y)) for v, y in zip(speeds, branch2)]
    h_f2 = np.array([HP.ride_heights(p2, y)[0] for y in branch2])
    v_bump = float(np.interp(p2.front.h_bump, h_f2[::-1], speeds[::-1])) * KMH   # front reaches its bump stop

    fig, axes = plt.subplots(1, 3, figsize=(13.6, 4.5), layout="constrained")
    for ax, lam, name, xlo in ((axes[0], lam1, "1-DOF heave: poles as speed rises", -42),
                               (axes[1], lam2, "2-DOF heave + pitch: poles", -100)):
        ax.axvspan(0, 12, color=S.ORANGE, alpha=0.08, lw=0)
        for v, l in zip(speeds, lam):
            l = np.asarray(l)
            sc = ax.scatter(l.real, l.imag / (2 * np.pi), c=np.full(l.shape, v * KMH), cmap=S.SPEED_CMAP,
                            vmin=50, vmax=345, s=9, lw=0, zorder=3)
        ax.axvline(0, color=S.MUTED, lw=1.0)
        ax.set_xlim(xlo, 8)
        ax.set_xlabel("growth rate, Re λ (1/s)")
        ax.set_ylabel("frequency, Im λ / 2π (Hz)")
        ax.set_title(name)
        ax.text(0.99, 0.03, "unstable", transform=ax.transAxes, ha="right", color=S.TEXT2, fontsize=9)
    cb = fig.colorbar(sc, ax=axes[1], pad=0.02, fraction=0.05)
    cb.set_label("speed (km/h)", color=S.TEXT2)
    cb.outline.set_visible(False)

    ax = axes[2]
    ax.axhspan(0, 10, color=S.ORANGE, alpha=0.08, lw=0)
    ax.axhline(0, color=S.MUTED, lw=1.0)
    g1 = np.array([l.real.max() for l in lam1])
    g2 = np.array([np.asarray(l).real.max() for l in lam2])
    ax.plot(speeds * KMH, g1, color=S.BLUE, label="1-DOF heave")
    ax.plot(speeds * KMH, g2, color=S.ORANGE, label="2-DOF heave + pitch")
    S.dot(ax, on1.speed * KMH, 0.0, S.BLUE)
    S.dot(ax, on2.speed * KMH, 0.0, S.ORANGE)
    ax.annotate(f"Hopf onset\n{on2.speed * KMH:.0f} km/h (2-DOF)\n{on1.speed * KMH:.0f} km/h (1-DOF)",
                (on1.speed * KMH, 0), xytext=(-122, 14), textcoords="offset points", color=S.TEXT2, fontsize=9.5)
    ax.annotate("front reaches\nits bump stop", (v_bump, float(np.interp(v_bump, speeds * KMH, g2))), xytext=(-86, 6),
                textcoords="offset points", color=S.TEXT2, fontsize=9.5, arrowprops=dict(arrowstyle="-", color=S.MUTED, lw=0.8))
    ax.set_ylim(-6, 4.5)
    ax.set_xlim(50, 345)
    ax.set_xlabel("speed (km/h)")
    ax.set_ylabel("growth rate of least-stable mode (1/s)")
    ax.set_title("Bounce goes unstable near 290 km/h")
    ax.legend(loc="lower left")
    S.save(fig, FIG / "02_eigenvalue_locus.png")
    res["eigen_scan"] = {"speeds_kmh": [50.0, 345.0], "one_dof_max_growth_at_345": float(g1[-1]),
                         "two_dof_max_growth_at_345": float(g2[-1]), "two_dof_front_reaches_bump_stop_kmh": v_bump}


# ----------------------------------------------------------------------------- 3. onset against lag
def fig_onset_vs_lag(p, res):
    fig, axes = plt.subplots(1, 2, figsize=(11.6, 4.9), layout="constrained", sharey=True)
    damp = [0.5, 1.0, 2.0]
    out = {}
    taus = np.geomspace(0.004, 0.25, 36)
    kappas = np.geomspace(0.08, 5.0, 36)
    for ax, xs, mode, xlabel in ((axes[0], taus, "constant", "lag time constant τ (ms)"),
                                 (axes[1], kappas, "convective", "lag distance κ (floor lengths)")):
        for mult, col in zip(damp, S.RAMP[1:]):
            q0 = p.with_(c=p.c * mult)
            v_on = []
            for x in xs:
                lag = AeroLag("constant", tau=float(x)) if mode == "constant" else AeroLag("convective", kappa=float(x), length=p.lag.length)
                on = H.find_onset(q0.with_(lag=lag), 1.0, V_MAX, n_scan=160)
                v_on.append(on.speed * KMH if on.kind == "hopf" else np.nan)
            v_on = np.array(v_on)
            xplot = xs * 1e3 if mode == "constant" else xs
            ax.plot(xplot, v_on, color=col, label=f"damping ratio {q0.zeta:.2f}")
            if np.isfinite(v_on).any():
                i = int(np.nanargmin(v_on))
                S.dot(ax, xplot[i], v_on[i], col)
                out[f"{mode}_zeta_{q0.zeta:.2f}"] = {"min_onset_kmh": float(v_on[i]), "at": float(xs[i]),
                                                      "onset_exists_from": float(xs[np.isfinite(v_on)].min()),
                                                      "onset_exists_to": float(xs[np.isfinite(v_on)].max())}
            else:
                out[f"{mode}_zeta_{q0.zeta:.2f}"] = {"min_onset_kmh": None}
        ax.set_xscale("log")
        ax.set_xlabel(xlabel)
        ax.set_ylim(240, 400)
    axes[0].set_ylabel("porpoising onset speed (km/h)")
    axes[0].set_title("Constant lag: onset is earliest when τ ≈ 1/ωₙ")
    axes[1].set_title("Lag that shrinks with speed (τ = κ·L/V)")
    axes[0].axvline(1e3 / p.omega_n, color=S.MUTED, lw=1.0)
    axes[0].text(1e3 / p.omega_n * 1.07, 395, "1/ωₙ", color=S.TEXT2, fontsize=9.5, va="top")
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="outside lower center", ncols=3)
    axes[1].text(0.98, 0.04, "a line ends where no onset occurs below 400 km/h", transform=axes[1].transAxes,
                 ha="right", color=S.TEXT2, fontsize=9)
    for ax in axes:
        ax.xaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: f"{v:g}"))
    S.save(fig, FIG / "03_onset_vs_lag.png")
    res["onset_vs_lag"] = out
    res["onset_vs_lag"]["one_over_omega_n_ms"] = 1e3 / p.omega_n


# ----------------------------------------------------------------------------- 4. time traces and phase portraits
def fig_time_and_phase(p, onset, res):
    fig, axes = plt.subplots(2, 2, figsize=(12.2, 7.6), layout="constrained")
    out = {}
    for col, factor in enumerate((0.97, 1.03)):
        V = factor * onset.speed
        e = H.equilibrium_near(p, V, onset.h_e)
        t, y = rk4(H.rhs(p, V), kick_state(p, V, e.h, 2e-3), 60.0, DT)
        osc = steady_oscillation(t, y[:, 0], 5.0)
        out[f"{factor:.2f}"] = {"speed_kmh": V * KMH, "equilibrium_mm": e.h * 1e3, "final_amplitude_mm": osc.amplitude * 1e3,
                                "final_frequency_hz": osc.frequency, "min_ride_height_mm": float(y[-20000:, 0].min() * 1e3),
                                "max_ride_height_mm": float(y[-20000:, 0].max() * 1e3)}
        colr = S.BLUE if factor < 1 else S.ORANGE
        show = t <= 14.0
        ax = axes[0, col]
        ax.axhline(e.h * 1e3, color=S.MUTED, lw=1.0)
        ax.plot(t[show], y[show, 0] * 1e3, color=colr, lw=1.3)
        ax.set_xlim(0, 14)
        ax.set_ylim(0, 34)
        ax.set_xlabel("time after a 2 mm kick (s)")
        ax.set_ylabel("ride height (mm)")
        word = "decays" if factor < 1 else "grows to a limit cycle"
        ax.set_title(f"{V * KMH:.0f} km/h ({(factor - 1) * 100:+.0f}% from onset): a kick {word}")
        ax.axhline(p.h_bump * 1e3, color=S.MUTED, lw=1.0)
        ax.text(14.15, p.h_bump * 1e3, "bump stop", va="center", color=S.TEXT2, fontsize=9, clip_on=False)
        ax.text(14.15, e.h * 1e3, "equilibrium", va="center", color=S.TEXT2, fontsize=9, clip_on=False)

        ax = axes[1, col]
        n = int(14.0 / DT)
        seg = 400
        for i in range(0, n - seg, seg):   # fade from light (early) to full colour (late)
            ax.plot(y[i:i + seg + 1, 0] * 1e3, y[i:i + seg + 1, 1], color=colr, lw=1.1, alpha=0.15 + 0.85 * i / n)
        S.dot(ax, e.h * 1e3, 0.0, S.TEXT, size=6.5)
        ax.axvline(p.h_bump * 1e3, color=S.MUTED, lw=1.0)
        ax.axvline(p.curve.h_peak * 1e3, color=S.MUTED, lw=1.0)
        ax.set_xlim(0, 34)
        ax.set_ylim(-0.62, 0.62)
        ax.text(p.h_bump * 1e3 + 0.4, 0.57, "bump stop", color=S.TEXT2, fontsize=9, va="top")
        ax.text(p.curve.h_peak * 1e3 - 0.4, 0.57, "downforce peak", color=S.TEXT2, fontsize=9, va="top", ha="right")
        ax.set_xlabel("ride height (mm)")
        ax.set_ylabel("vertical velocity (m/s)")
        ax.set_title("Phase portrait (trail darkens with time)")
    S.save(fig, FIG / "04_time_and_phase.png")
    res["kick_response"] = out


# ----------------------------------------------------------------------------- 5. energy
def fig_energy(p, onset, res):
    V = 1.03 * onset.speed
    e = H.equilibrium_near(p, V, onset.h_e)
    t, y = rk4(H.rhs(p, V), kick_state(p, V, e.h, 1e-4), 40.0, DT)
    p_in, p_out = H.powers(p, V, y.T)
    tm, (w_in, w_out) = cycle_integrals(t, y[:, 0] - e.h, p_in, p_out)
    tc = upward_crossings(t, y[:, 0] - e.h)
    idx = np.searchsorted(t, tc)
    amp = np.array([0.5 * np.ptp(y[i:j + 1, 0]) for i, j in zip(idx[:-1], idx[1:])]) * 1e3   # mm, per cycle

    fig, axes = plt.subplots(1, 2, figsize=(12.2, 4.7), layout="constrained")
    ax = axes[0]
    grow = np.concatenate([[True], np.diff(amp) > 1e-9])   # the growing part of the run
    ax.plot(amp[grow], w_in[grow], color=S.BLUE, label="aero work in")
    ax.plot(amp[grow], w_out[grow], color=S.ORANGE, label="damper dissipation")
    late = tm > tm[-1] - 5.0
    a_lc, w_lc = float(np.mean(amp[late])), float(np.mean(w_in[late]))
    S.dot(ax, a_lc, w_lc, S.TEXT, size=7)
    ax.annotate(f"limit cycle: in = out\n= {w_lc:.1f} J per cycle", (a_lc, w_lc), xytext=(-150, -6), textcoords="offset points",
                color=S.TEXT2, fontsize=9.5)
    rh = H.routh_hurwitz(p, e.h, V)
    lam = H.eigenvalues(p, e.h, V)
    w = abs(lam[np.argmax(lam.real)].imag)
    early = (tm > 2.0) & (amp < 0.3)
    ratio_meas = float(np.mean(w_in[early] / w_out[early]))
    ratio_theory = rh.G * rh.tau / (p.c * (1 + (w * rh.tau) ** 2))
    i_mid = int(np.argmin(np.abs(amp - 7.0)))
    ax.annotate(f"gap = net energy gained per cycle\n(in/out = {ratio_meas:.2f} at small amplitude)", (7.0, 0.5 * (w_in[i_mid] + w_out[i_mid])),
                xytext=(-118, 52), textcoords="offset points", color=S.TEXT2, fontsize=9.5,
                arrowprops=dict(arrowstyle="-", color=S.MUTED, lw=0.8))
    ax.set_xlim(0, 14)
    ax.set_ylim(0, None)
    ax.set_xlabel("oscillation amplitude (mm)")
    ax.set_ylabel("energy per cycle (J)")
    ax.set_title(f"{V * KMH:.0f} km/h: aero work exceeds damper loss until they meet")
    ax.legend(loc="upper left")

    ax = axes[1]
    i0, i1 = idx[-2], idx[-1]   # exactly one cycle of the limit cycle
    hh = np.linspace(0.0, 0.034, 400)
    ax.plot(hh * 1e3, H.f_qs(p, hh, V) / 1e3, color=S.TEXT, lw=1.4, label="quasi-steady force (no lag)")
    ax.fill(y[i0:i1 + 1, 0] * 1e3, y[i0:i1 + 1, 2] / 1e3, color=S.BLUE, alpha=0.10, lw=0)
    ax.plot(y[i0:i1 + 1, 0] * 1e3, y[i0:i1 + 1, 2] / 1e3, color=S.BLUE, label="actual lagged force, one cycle")
    for frac in (0.50, 0.03):   # direction arrows: mid-way down the upper branch, and on the way back up
        i = i0 + int(frac * (i1 - i0))
        ax.annotate("", (y[i + 12, 0] * 1e3, y[i + 12, 2] / 1e3), (y[i, 0] * 1e3, y[i, 2] / 1e3),
                    arrowprops=dict(arrowstyle="-|>", color=S.BLUE, lw=0, mutation_scale=16))
    ax.text(22.5, 17.3, "going down:\nforce is high", color=S.TEXT2, fontsize=9.5, ha="center", va="center")
    ax.text(24.5, 14.2, "coming up:\nforce is low", color=S.TEXT2, fontsize=9.5, ha="center", va="center")
    ax.set_xlim(0, 34)
    ax.set_xlabel("ride height (mm)")
    ax.set_ylabel("downforce (kN)")
    ax.set_title("The lag opens a loop; its area is the energy pumped in")
    ax.legend(loc="lower right")
    S.save(fig, FIG / "05_energy_balance.png")

    # Area of the force-height loop = -(closed integral of F dh). The path must be closed
    # explicitly: the force is ~15 kN, so a 0.2 mm gap between first and last sample would
    # alone contribute ~3 J.
    hc, fc = np.append(y[i0:i1, 0], y[i0, 0]), np.append(y[i0:i1, 2], y[i0, 2])
    loop_area = float(-np.sum(0.5 * (fc[1:] + fc[:-1]) * np.diff(hc)))
    res["energy"] = {
        "speed_kmh": V * KMH,
        "small_amplitude_in_over_out_measured": ratio_meas,
        "small_amplitude_in_over_out_formula_G_tau_over_c_1_plus_w2tau2": float(ratio_theory),
        "limit_cycle_amplitude_mm": a_lc,
        "limit_cycle_aero_work_J_per_cycle": float(np.mean(w_in[late])),
        "limit_cycle_damper_dissipation_J_per_cycle": float(np.mean(w_out[late])),
        "limit_cycle_force_height_loop_area_J": loop_area,
    }
    # Same measurement below onset, for the report (no figure).
    Vb = 0.97 * onset.speed
    eb = H.equilibrium_near(p, Vb, onset.h_e)
    tb, yb = rk4(H.rhs(p, Vb), kick_state(p, Vb, eb.h, 1e-4), 6.0, DT)
    pb_in, pb_out = H.powers(p, Vb, yb.T)
    _, (wb_in, wb_out) = cycle_integrals(tb, yb[:, 0] - eb.h, pb_in, pb_out)
    res["energy"]["below_onset_in_over_out"] = float(np.mean(wb_in[5:] / wb_out[5:]))
    rhb = H.routh_hurwitz(p, eb.h, Vb)
    lamb = H.eigenvalues(p, eb.h, Vb)
    wb = abs(lamb[np.argmax(lamb.real)].imag)
    res["energy"]["below_onset_in_over_out_formula"] = float(rhb.G * rhb.tau / (p.c * (1 + (wb * rhb.tau) ** 2)))


# ----------------------------------------------------------------------------- 6. bifurcation diagram
def _settled_amplitudes(p, onset, delta, kicks, duration, window=5.0):
    """Oscillation amplitude (mm) after `duration` s for every (speed, kick) pair, in one batch."""
    speeds = onset.speed * (1 + delta)
    h_e = np.array([H.equilibrium_near(p, float(v), onset.h_e).h for v in speeds])
    V = np.tile(speeds, len(kicks))
    he = np.tile(h_e, len(kicks))
    dh = np.repeat(np.asarray(kicks, dtype=float), len(speeds))
    t, y = rk4(H.rhs(p, V), kick_state(p, V, he, dh), duration, DT, sample_every=10)
    late = t >= t[-1] - window
    amp = 0.5 * (y[late, 0].max(axis=0) - y[late, 0].min(axis=0)) * 1e3
    hmin = y[late, 0].min(axis=0) * 1e3
    return speeds, amp.reshape(len(kicks), -1), hmin.reshape(len(kicks), -1)


def fig_bifurcation(p, onset, res):
    t0 = time.perf_counter()
    # Wide view: -6% to +10% of onset. Zoom: +-0.5%, where critical slowing-down needs long runs.
    d_wide = np.linspace(-0.06, 0.10, 33)
    v_wide, a_wide, m_wide = _settled_amplitudes(p, onset, d_wide, [5e-5, 0.012], 150.0)
    d_zoom = np.linspace(-0.005, 0.005, 21)
    v_zoom, a_zoom, m_zoom = _settled_amplitudes(p, onset, d_zoom, [5e-4, -0.0105], 600.0)
    elapsed = time.perf_counter() - t0

    # Square-root law of a supercritical Hopf: A^2 is linear in speed just above onset.
    free = (a_zoom[0] > 1.0) & (m_zoom[0] > p.h_bump * 1e3 + 0.05) & (d_zoom > 0.0003)   # oscillating, clear of the bump stop
    slope, intercept = np.polyfit(v_zoom[free] * KMH, a_zoom[0][free] ** 2, 1)
    v_c_fit = -intercept / slope
    hits = v_zoom[m_zoom[0] < p.h_bump * 1e3]
    v_hit = float(hits.min() * KMH) if len(hits) else None

    fig, axes = plt.subplots(1, 2, figsize=(12.2, 4.7), layout="constrained")
    for ax, v, a, lab in ((axes[0], v_wide, a_wide, ("0.05 mm kick", "12 mm kick")),
                          (axes[1], v_zoom, a_zoom, ("0.5 mm kick", "10.5 mm kick"))):
        ax.axvline(onset.speed * KMH, color=S.MUTED, lw=1.0)
        ax.plot(v * KMH, a[1], "o", color=S.ORANGE, ms=7.5, mec=S.SURFACE, mew=1.2, label=f"after a {lab[1]}")
        ax.plot(v * KMH, a[0], "o", color=S.BLUE, ms=4.2, mec=S.SURFACE, mew=0.8, label=f"after a {lab[0]}")
        ax.set_xlabel("speed (km/h)")
        ax.set_ylim(-0.6, 18)
    axes[0].set_ylabel("settled oscillation amplitude (mm)")
    axes[0].set_title("Wide view: nothing, then a large bounce")
    axes[0].text(onset.speed * KMH - 0.8, 17.2, "predicted\nonset", ha="right", va="top", color=S.TEXT2, fontsize=9.5)
    axes[0].legend(loc="upper left", bbox_to_anchor=(0.0, 0.86))
    ax = axes[1]
    vv = np.linspace(v_c_fit, v_zoom[free].max() * KMH, 200)
    ax.plot(vv, np.sqrt(np.maximum(slope * vv + intercept, 0.0)), color=S.TEXT, lw=1.2, zorder=2, label="square-root law fit")
    ax.set_title("Zoom on ±0.5%: amplitude grows continuously from zero")
    ax.text(onset.speed * KMH - 0.03, 17.2, "predicted\nonset", ha="right", va="top", color=S.TEXT2, fontsize=9.5)
    if v_hit is not None:
        i = int(np.argmin(np.abs(v_zoom * KMH - v_hit)))
        ax.annotate("bump stop\nreached", (v_hit, a_zoom[0][i]), xytext=(-8, 26), textcoords="offset points",
                    ha="right", color=S.TEXT2, fontsize=9.5, arrowprops=dict(arrowstyle="-", color=S.MUTED, lw=0.8))
    ax.legend(loc="upper left", bbox_to_anchor=(0.0, 0.86))
    ax.xaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: f"{v:.1f}"))
    S.save(fig, FIG / "06_bifurcation.png")

    same = float(np.max(np.abs(a_zoom[0] - a_zoom[1])[np.abs(d_zoom) > 0.0008]))
    res["bifurcation"] = {
        "wall_seconds": elapsed,
        "type": "supercritical Hopf (amplitude grows continuously from zero as sqrt(V - V_c); same attractor from small and large kicks)",
        "sqrt_law_amplitude_mm_per_sqrt_kmh": float(np.sqrt(slope)),
        "onset_kmh_extrapolated_from_limit_cycle_amplitudes": float(v_c_fit),
        "onset_kmh_predicted": onset.speed * KMH,
        "max_difference_between_small_and_large_kick_mm_away_from_onset": same,
        "bump_stop_first_reached_kmh": v_hit,
        "bump_stop_first_reached_pct_above_onset": (v_hit / (onset.speed * KMH) - 1) * 100 if v_hit else None,
        "zoom_table": [{"delta_pct": float(d * 100), "speed_kmh": float(v * KMH), "amp_small_kick_mm": float(a), "amp_large_kick_mm": float(b),
                        "min_ride_height_mm": float(m)} for d, v, a, b, m in zip(d_zoom, v_zoom, a_zoom[0], a_zoom[1], m_zoom[0])],
        "wide_table": [{"delta_pct": float(d * 100), "speed_kmh": float(v * KMH), "amp_small_kick_mm": float(a), "amp_large_kick_mm": float(b),
                        "min_ride_height_mm": float(m)} for d, v, a, b, m in zip(d_wide, v_wide, a_wide[0], a_wide[1], m_wide[0])],
    }
    # What limits the bounce? Remove the bump stop and look.
    q = p.with_(bump_on=False)
    Vn = 1.03 * onset.speed
    en = H.equilibrium_near(q, Vn, onset.h_e)
    tn, yn = rk4(H.rhs(q, Vn), kick_state(q, Vn, en.h, 1e-3), 60.0, DT)
    res["bifurcation"]["without_bump_stop_at_plus_3pct"] = {
        "min_ride_height_mm": float(yn[-20000:, 0].min() * 1e3), "max_ride_height_mm": float(yn[-20000:, 0].max() * 1e3)}


# ----------------------------------------------------------------------------- 7. two-DOF limit cycle
def fig_two_dof(p, onset, res):
    V = 1.03 * onset.speed
    y0 = HP.equilibrium_branch(p, np.linspace(1.0, V, 40))[-1]
    y_e = y0.copy()
    y0[HP.Z] += 2e-3
    t, y = rk4(HP.rhs(p, V), y0, 60.0, DT)
    h_f, h_r = HP.ride_heights(p, y.T)
    osc_f, osc_r = steady_oscillation(t, h_f, 5.0), steady_oscillation(t, h_r, 5.0)
    win = t >= t[-1] - 1.2
    tt = t[win] - t[win][0]

    fig, axes = plt.subplots(1, 2, figsize=(12.2, 4.5), layout="constrained")
    ax = axes[0]
    ax.plot(tt, h_r[win] * 1e3, color=S.ORANGE, label="rear")
    ax.plot(tt, h_f[win] * 1e3, color=S.BLUE, label="front")
    ax.axhline(p.front.h_bump * 1e3, color=S.MUTED, lw=1.0)
    ax.text(1.21, p.front.h_bump * 1e3, "bump stop", va="center", color=S.TEXT2, fontsize=9, clip_on=False)
    ax.set_xlim(0, 1.2)
    ax.set_ylim(0, 38)
    ax.set_xlabel("time (s)")
    ax.set_ylabel("ride height (mm)")
    ax.set_title(f"2-DOF limit cycle at {V * KMH:.0f} km/h: the rear bounces more")
    ax.legend(loc="upper left", ncols=2)
    ax = axes[1]
    ax.plot(tt, y[win, HP.FR] / 1e3, color=S.ORANGE, label="rear axle")
    ax.plot(tt, y[win, HP.FF] / 1e3, color=S.BLUE, label="front axle")
    ax.set_xlim(0, 1.2)
    ax.set_xlabel("time (s)")
    ax.set_ylabel("aero load (kN)")
    ax.set_ylim(5.5, 11.6)
    ax.set_title("Lagged aero load on each axle")
    ax.legend(loc="upper left", ncols=2)
    S.save(fig, FIG / "07_two_dof_limit_cycle.png")
    res["two_dof_limit_cycle"] = {
        "speed_kmh": V * KMH, "front_equilibrium_mm": float(HP.ride_heights(p, y_e)[0] * 1e3),
        "rear_equilibrium_mm": float(HP.ride_heights(p, y_e)[1] * 1e3),
        "front_amplitude_mm": osc_f.amplitude * 1e3, "rear_amplitude_mm": osc_r.amplitude * 1e3,
        "frequency_hz": osc_r.frequency, "pitch_amplitude_mrad": float(0.5 * np.ptp(y[t >= t[-1] - 5.0, HP.TH]) * 1e3),
    }


# ----------------------------------------------------------------------------- measured onset
def measured_onset(p, onset):
    """Onset speed measured from the nonlinear simulation alone.

    Simulate a 0.01 micron disturbance at five speeds around the prediction, fit the
    envelope growth rate of each, and find where it crosses zero (cubic through the points).
    """
    speeds = onset.speed * np.array([0.98, 0.99, 1.0, 1.01, 1.02])
    h_e = np.array([H.equilibrium_near(p, float(v), onset.h_e).h for v in speeds])
    t, y = rk4(H.rhs(p, speeds), kick_state(p, speeds, h_e, 1e-8), 10.0, DT)
    sig = np.array([envelope_growth(t, y[:, 0, i] - h_e[i], t_start=1.0).sigma for i in range(len(speeds))])
    roots = np.roots(np.polyfit(speeds - onset.speed, sig, 3))
    root = roots[np.argmin(np.abs(roots))].real + onset.speed
    predicted = [float(H.eigenvalues(p, float(h), float(v)).real.max()) for h, v in zip(h_e, speeds)]
    return float(root), sig.tolist(), predicted, (speeds * KMH).tolist()


def main():
    S.apply()
    t_start = time.perf_counter()
    p1, p2 = params.load_heave(), params.load_heave_pitch()
    res = {"note": "ASSUMED illustrative aero map and parameters (config/eras/illustrative.toml). Not real car data."}

    on_eig = H.find_onset(p1, 1.0, V_MAX)
    on_rh = H.find_onset(p1, 1.0, V_MAX, method="routh")
    on2 = HP.find_onset(p2, 1.0, V_MAX)
    rh = H.routh_hurwitz(p1, on_eig.h_e, on_eig.speed)
    v_meas, sig_sim, sig_lin, sig_speeds = measured_onset(p1, on_eig)
    res["one_dof"] = {
        "natural_frequency_hz": p1.omega_n / (2 * np.pi), "damping_ratio": p1.zeta,
        "onset_kind": on_eig.kind,
        "onset_kmh_eigenvalues": on_eig.speed * KMH, "onset_kmh_routh_hurwitz": on_rh.speed * KMH,
        "onset_kmh_measured_from_simulation": v_meas * KMH,
        "measured_minus_predicted_kmh": (v_meas - on_eig.speed) * KMH,
        "onset_frequency_hz": on_eig.frequency, "onset_equilibrium_mm": on_eig.h_e * 1e3,
        "peak_ride_height_mm": p1.curve.h_peak * 1e3,
        "onset_G_N_per_m": rh.G, "onset_G_crit_N_per_m": rh.G_crit, "G_over_k_at_onset": rh.G / p1.k,
        "min_possible_G_crit_over_k_4zeta_1_plus_zeta": 4 * p1.zeta * (1 + p1.zeta),
        "omega_tau_at_onset": 2 * np.pi * on_eig.frequency * rh.tau,
        "growth_rate_check": {"speeds_kmh": sig_speeds, "simulated_1_per_s": sig_sim, "eigenvalue_1_per_s": sig_lin},
        "rk4_stability_margin_at_onset": stability_margin(H.jacobian(p1, on_eig.h_e, on_eig.speed), DT),
        "rk4_stability_margin_on_bump_stop": stability_margin(H.jacobian(p1, 0.003, on_eig.speed), DT),
        "divergence_index_max": float(H.divergence_index(p1, np.linspace(p1.curve.h_peak, p1.h0, 2000)).max()),
    }
    conv = H.find_onset(p1.with_(lag=AeroLag("convective", kappa=p1.lag.kappa, length=p1.lag.length)), 1.0, V_MAX)
    off = H.find_onset(p1.with_(lag=AeroLag("off")), 1.0, V_MAX)
    res["one_dof"]["onset_kmh_convective_lag"] = conv.speed * KMH if conv.kind == "hopf" else None
    res["one_dof"]["onset_kind_no_lag"] = off.kind
    y_rest = HP.equilibrium(p2, 1.0)
    lam_rest = np.linalg.eigvals(HP.jacobian_analytical(p2, 1.0, y_rest))
    res["two_dof"] = {
        "onset_kind": on2.kind, "onset_kmh": on2.speed * KMH, "onset_frequency_hz": on2.frequency,
        "onset_front_ride_height_mm": on2.h_f * 1e3, "onset_rear_ride_height_mm": on2.h_r * 1e3,
        "mode_front_over_rear_amplitude": on2.front_rear_ratio, "mode_front_rear_phase_deg": np.degrees(on2.front_rear_phase),
        "modes_at_rest_hz_and_damping_ratio": sorted([[abs(l.imag) / (2 * np.pi), -l.real / abs(l)] for l in lam_rest if l.imag > 1e-9]),
        "onset_kind_no_lag": HP.find_onset(p2.with_(lag=AeroLag("off")), 1.0, V_MAX).kind,
        "onset_kmh_pitch_locked": HP.find_onset(p2.with_(pitch_on=False), 1.0, V_MAX).speed * KMH,
        "onset_kmh_rigid_tires": (lambda o: o.speed * KMH if o.kind == "hopf" else o.kind)(HP.find_onset(p2.with_(tire_on=False), 1.0, V_MAX)),
        "rk4_stability_margin_at_onset": stability_margin(HP.jacobian_analytical(p2, on2.speed, HP.equilibrium_branch(p2, np.linspace(1, on2.speed, 40))[-1]), DT),
    }

    fig_mechanism(p1, on_eig, res)
    fig_eigenvalues(p1, p2, on_eig, on2, res)
    fig_onset_vs_lag(p1, res)
    fig_time_and_phase(p1, on_eig, res)
    fig_energy(p1, on_eig, res)
    fig_bifurcation(p1, on_eig, res)
    fig_two_dof(p2, on2, res)

    res["wall_seconds_total"] = time.perf_counter() - t_start
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=2) + "\n")
    shown = {k: ({kk: vv for kk, vv in v.items() if not kk.endswith("table")} if isinstance(v, dict) else v) for k, v in res.items()}
    print(json.dumps(shown, indent=1))


if __name__ == "__main__":
    main()
