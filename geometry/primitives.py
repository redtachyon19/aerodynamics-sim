"""Small closed-mesh builders. Every function returns (vertices, faces) with outward normals."""

import numpy as np


def orient(v, f):
    """Flip all faces if the enclosed volume is negative."""
    t = v[f]
    vol = np.einsum("ij,ij->i", t[:, 0], np.cross(t[:, 1], t[:, 2])).sum()
    return (v, f) if vol > 0 else (v, f[:, ::-1])


def loft(sections):
    """Closed tube through rings of equal size: sections (m, n, 3), ends capped with a fan."""
    s = np.asarray(sections, float)
    m, n = s.shape[:2]
    v = s.reshape(-1, 3)
    i, j = np.meshgrid(np.arange(m - 1), np.arange(n), indexing="ij")
    a, b = i * n + j, i * n + (j + 1) % n
    c, d = a + n, b + n
    f = np.concatenate([np.stack([a, b, d], -1).reshape(-1, 3), np.stack([a, d, c], -1).reshape(-1, 3)])
    caps = []
    for ring, flip in ((0, True), (m - 1, False)):
        v = np.vstack([v, s[ring].mean(0)])
        k = np.arange(n)
        t = np.stack([ring * n + k, ring * n + (k + 1) % n, np.full(n, len(v) - 1)], -1)
        caps.append(t[:, ::-1] if flip else t)
    return orient(v, np.concatenate([f] + caps))


def slab(X, Y, bottom, top):
    """Closed solid between two height fields on the same structured (m, n) grid."""
    m, n = X.shape
    lo = np.stack([X, Y, bottom], -1).reshape(-1, 3)
    hi = np.stack([X, Y, top], -1).reshape(-1, 3)
    v, N = np.vstack([lo, hi]), m * n
    i, j = np.meshgrid(np.arange(m - 1), np.arange(n - 1), indexing="ij")
    a = (i * n + j).ravel()
    b, c, d = a + 1, a + n, a + n + 1
    up = np.concatenate([np.stack([a, c, d], -1), np.stack([a, d, b], -1)])
    faces = [up + N, up[:, ::-1]]
    rim = np.concatenate([np.arange(n - 1), np.arange(m - 1) * n + n - 1, (m - 1) * n + np.arange(n - 1, 0, -1),
                          np.arange(m - 1, 0, -1) * n])
    nx = np.roll(rim, -1)
    # rim runs along +y at x = min, i.e. clockwise from above; walls face outward accordingly
    faces += [np.stack([rim, rim + N, nx + N], -1), np.stack([rim, nx + N, nx], -1)]
    f = np.concatenate(faces)
    return orient(v, f)


def ahmed_mesh(angle_deg, L=1.044, W=0.389, H=0.288, R=0.100, slant=0.222, n=120):
    """Ahmed body: rounded nose, box, slanted rear upper face. x = 0 at the nose, z = 0 at the underside."""
    a = np.radians(angle_deg)
    xs = np.concatenate([R * (1 - np.cos(np.linspace(0, np.pi / 2, 24))), np.linspace(R, L - slant * np.cos(a), 20)[1:],
                         np.linspace(L - slant * np.cos(a), L, 16)[1:]])
    th = 2 * np.pi * (np.arange(n) + 0.5) / n
    rings = []
    for x in xs:
        k = R - np.sqrt(max(R**2 - (R - x) ** 2, 0)) if x < R else 0.0
        top = H - k - max(0.0, x - (L - slant * np.cos(a))) * np.tan(a)
        # rectangle traced by angle, with the nose edges pulled in by k on every side
        hw, z0, z1 = W / 2 - k, k, top
        c, s = np.cos(th), np.sin(th)
        r = 1 / np.maximum(np.abs(c), np.abs(s))
        rings.append(np.stack([np.full(n, x), hw * r * c, (z0 + z1) / 2 + (z1 - z0) / 2 * r * s], -1))
    return loft(rings)
