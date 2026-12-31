"""Physics tests for the lattice Boltzmann core: exact solutions and conservation, on tiny grids."""

import warnings

warnings.filterwarnings("ignore", category=SyntaxWarning)
import numpy as np
import pytest

from lbm import solver as S
from lbm.lattice import D2Q9, D3Q19, D3Q27


@pytest.fixture(scope="module", autouse=True)
def gpu():
    S.init()


@pytest.mark.parametrize("lat", [D2Q9, D3Q19, D3Q27])
def test_lattice_moments(lat):
    c, w = lat.c.astype(float), lat.w
    assert w.sum() == pytest.approx(1)
    assert np.allclose(np.einsum("q,qa,qb->ab", w, c, c), np.eye(lat.D) / 3)
    assert (lat.c[lat.opposite] == -lat.c).all()
    for a in range(lat.D):
        m = lat.c[lat.mirror(a)]
        assert (m[:, a] == -lat.c[:, a]).all()


def test_moving_road_leaves_uniform_flow_alone():
    """Air and road at the same speed: nothing may happen, even when disturbed by noise at low viscosity."""
    U = 0.06
    s = S.Solver(D3Q19, (32, 8, 12), U, U / 500, lo=["slip", "road"], hi=["slip", "slip"], wall_u_lo=[0.0, U])
    s.step(20)
    assert np.abs(s.snapshot()[1:-1, ..., 1] / U - 1).max() < 1e-5
    noise = 0.01 * U * np.random.default_rng(0).standard_normal((32, 8, 12, 3))
    for q in range(19):
        s.fa[q].from_numpy((s.fa[q].to_numpy() + 3 * s.w[q] * (noise @ D3Q19.c[q].astype(float))).astype(np.float32))
    s.step(2000)
    err = s.snapshot()[2:-2, ..., 1:] / U - [1, 0, 0]
    assert np.sqrt((err**2).mean()) < 0.01


def test_couette_profile_and_wall_position():
    """Road moving under a fixed ceiling: the profile is a parabola (the inlet lets no net flow in, which sets up
    a pressure gradient) that reaches the wall speeds exactly at the walls, half a cell outside the grid."""
    U, n = 0.05, 12
    s = S.Solver(D2Q9, (60, n), 0.0, 0.1, lo=["wall"], hi=["wall"], wall_u_lo=[U])
    s.step(4000)
    z = (np.arange(n) + 0.5) / n
    c = np.polyfit(z, s.snapshot()[30, :, 1] / U, 2)
    assert np.polyval(c, 0.0) == pytest.approx(1.0, abs=0.005)
    assert np.polyval(c, 1.0) == pytest.approx(0.0, abs=0.005)


def test_road_friction_slows_air_at_the_set_rate():
    """A stopped road under moving air takes momentum at wall_cf * rho * U^2 per unit area."""
    U, n, cf = 0.05, 10, 0.002
    s = S.Solver(D2Q9, (200, n), U, 0.02, lo=["road"], hi=["slip"], wall_u_lo=[0.0], wall_cf=cf)
    s.step(6000)
    m = s.snapshot()
    flux = lambda i: ((1 + m[i, :, 0]) * m[i, :, 1] ** 2 + m[i, :, 0] / 3).sum()
    road = sum(cf * (1 + m[i, 0, 0]) * m[i, 0, 1] ** 2 for i in range(50, 150))
    assert flux(50) - flux(150) == pytest.approx(road, rel=0.1)


def test_sphere_sdf_and_symmetric_force():
    """A body on the axis of a symmetric domain feels drag and no side force."""
    n, D = 40, 10.0
    s = S.Solver(D3Q19, (60, n, n), 0.05, 0.02)
    g = np.meshgrid(np.arange(60) + 0.5, np.arange(n) + 0.5, np.arange(n) + 0.5, indexing="ij")
    s.set_body(np.sqrt((g[0] - 25) ** 2 + (g[1] - n / 2) ** 2 + (g[2] - n / 2) ** 2) - D / 2)
    s.step(1500)
    F = s.forces().sum((0, 1))
    assert F[0] > 0 and abs(F[1]) < 1e-3 * F[0] and abs(F[2]) < 1e-3 * F[0]


def test_mesh_sdf_of_overlapping_boxes():
    from geometry.primitives import slab
    from lbm.sdf import MeshSDF
    def box(x0, x1):
        X, Y = np.meshgrid([x0, x1], [4.0, 12.0], indexing="ij")
        v, f = slab(X, Y, np.full((2, 2), 5.0), np.full((2, 2), 11.0))
        return v[f]
    a, b = box(4.0, 12.0), box(9.0, 18.0)
    phi, tag = MeshSDF((24, 16, 16))(np.concatenate([a, b]), np.repeat([0, 1], [len(a), len(b)]))
    assert ((phi <= 0).sum()) == 14 * 8 * 6
    assert phi[3, 8, 8] == pytest.approx(0.5, abs=1e-3)
    assert tag[17, 8, 8] == 1 and tag[4, 8, 8] == 0
