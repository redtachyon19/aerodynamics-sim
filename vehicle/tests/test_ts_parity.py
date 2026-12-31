"""The browser's vehicle model must be the Python one: same trajectories, equilibrium and stability."""

import json
import shutil
import subprocess
from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest

from vehicle import heave_pitch as hp
from vehicle.aero import AeroLag, TableMap
from vehicle.integrate import rk4
from vehicle.params import load_heave_pitch

WEB = Path(__file__).resolve().parents[2] / "web"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


def params():
    p = load_heave_pitch()
    mean, rake = np.array([0.01, 0.02, 0.035, 0.05, 0.08]), np.array([0.0, 0.03])
    ref = p.aero
    H, R = np.meshgrid(mean, rake, indexing="ij")
    f, r = ref.axle_coeffs(H - R / 2, H + R / 2)
    return p.with_(aero=TableMap(mean, rake, f * p.S, r * p.S), S=1.0, lag=AeroLag("convective", kappa=0.6, length=3.5))


def run_ts(p, V, y0, steps, dt, every):
    ax = lambda a: {k: getattr(a, k) for k in ("k_s", "c_s", "k_t", "m_u", "h_static", "h_bump", "k_bump")}
    t = p.aero
    case = dict(V=V, y0=list(map(float, y0)), steps=steps, dt=dt, every=every, params=dict(
        m_s=p.m_s, I_y=p.I_y, a=p.a, b=p.b, rho=p.rho, front=ax(p.front), rear=ax(p.rear), kappa=p.lag.kappa, length=p.lag.length,
        lagOn=p.lagged, bumpOn=p.bump_on, aero=dict(mean=t.mean.tolist(), rake=t.rake.tolist(), front=t.front.tolist(), rear=t.rear.tolist())))
    r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "parity.ts"], cwd=WEB, input=json.dumps(case), capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


@pytest.mark.parametrize("kmh,lag", [(180, True), (290, True), (290, False)])
def test_same_physics_in_the_browser(kmh, lag):
    p = params()
    if not lag:
        p = p.with_(lag=replace(p.lag, mode="off"))
    V, dt = kmh / 3.6, 5e-4
    eq = hp.equilibrium(p, V)
    y0 = eq.copy()
    y0[hp.VZ] -= 0.2
    ts = run_ts(p, V, y0, 2000, dt, 20)
    _, py = rk4(hp.rhs(p, V), y0, 1.0, dt, 20)
    scale = np.abs(py).max(axis=0) + 1e-12
    assert np.max(np.abs(np.array(ts["y"]) - py) / scale) < 1e-8
    assert np.allclose(np.array(ts["eq"]) / scale, eq / scale, atol=1e-6)
    lam = np.linalg.eigvals(hp.jacobian_analytical(p, V, eq)).real.max()
    assert ts["growth"] == pytest.approx(lam, abs=2e-3)


def test_table_map_jacobian():
    m = params().aero
    for hf, hr in ((0.02, 0.031), (0.036, 0.05), (0.05, 0.07)):
        J, e = m.axle_coeff_jac(hf, hr), 1e-7
        for col, (a, b) in enumerate(((e, 0), (0, e))):
            num = (np.array(m.axle_coeffs(hf + a, hr + b)) - np.array(m.axle_coeffs(hf - a, hr - b))) / (2 * e)
            assert np.allclose(J[:, col], num, rtol=1e-5, atol=1e-5)
