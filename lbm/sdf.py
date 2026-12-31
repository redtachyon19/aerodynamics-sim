"""Triangle mesh -> signed distance and part tag on the lattice, on the GPU.

Sign: every vertical grid line is intersected with every triangle and the signed crossings are
summed, giving the winding number of each cell. Cells with winding > 0 are inside, so a body may
be a union of overlapping closed parts without any mesh booleans.
Distance: exact point-triangle distance in a narrow band around each triangle.

`offset` (cells) grows a part outward. A plate thinner than a cell can slip between cell centres
and vanish; growing thin parts is the price of keeping them, and it makes them fatter than drawn.
"""

import numpy as np
import taichi as ti

BAND = 3.0   # cells of exact distance around the surface
FAR = 1.0e3


@ti.func
def _seg(p, a, b):
    e = b - a
    t = ti.math.clamp((p - a).dot(e) / (e.dot(e) + 1e-20), 0.0, 1.0)
    return (p - a - t * e).norm()


@ti.func
def _tri(p, a, b, c):
    n = (b - a).cross(c - a)
    nn = n.dot(n) + 1e-20
    w = (b - a).cross(p - a).dot(n) / nn
    v = (p - a).cross(c - a).dot(n) / nn
    r = ti.abs((p - a).dot(n)) / ti.sqrt(nn)
    if v < 0 or w < 0 or v + w > 1:
        r = ti.min(_seg(p, a, b), _seg(p, b, c), _seg(p, c, a))
    return r


@ti.data_oriented
class MeshSDF:
    def __init__(self, shape):
        self.shape = tuple(shape)
        self.s = ti.field(ti.f32, shape=self.shape)
        self.wind = ti.field(ti.i32, shape=self.shape)
        self.tag = ti.field(ti.i32, shape=self.shape)

    def __call__(self, tris: np.ndarray, tags: np.ndarray, offsets: np.ndarray | None = None):
        """tris (n,3,3) in cell units, outward normals; tags (n,); offsets (n,) in cells.

        Returns phi (cells, > 0 outside) and the tag of the nearest part.
        """
        T = np.ascontiguousarray(tris, np.float32)
        off = np.zeros(len(T), np.float32) if offsets is None else np.ascontiguousarray(offsets, np.float32)
        g = np.ascontiguousarray(tags, np.int32)
        self._winding(T)
        self._distance(T, off)
        self._tags(T, g, off)
        return self.s.to_numpy(), self.tag.to_numpy().astype(np.uint8)

    @ti.kernel
    def _winding(self, T: ti.types.ndarray(ndim=3)):
        nx, ny, nz = self.shape
        for I in ti.grouped(self.wind):
            self.wind[I] = 0
        for n in range(T.shape[0]):
            a, b, c = [ti.Vector([T[n, m, 0], T[n, m, 1], T[n, m, 2]]) for m in range(3)]
            lo, hi = ti.min(a, b, c), ti.max(a, b, c)
            det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if ti.abs(det) > 1e-9:
                for i in range(ti.max(0, int(ti.floor(lo[0])) - 1), ti.min(nx, int(ti.floor(hi[0])) + 1)):
                    for j in range(ti.max(0, int(ti.floor(lo[1])) - 1), ti.min(ny, int(ti.floor(hi[1])) + 1)):
                        # grid lines nudged off mesh vertices and edges
                        x, y = i + 0.500137, j + 0.500211
                        v = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / det
                        w = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / det
                        if v >= 0 and w >= 0 and v + w < 1:
                            z = a[2] + v * (b[2] - a[2]) + w * (c[2] - a[2])
                            k = ti.max(0, int(ti.ceil(z - 0.5)))   # first cell centre above the crossing
                            if k < nz:
                                self.wind[i, j, k] += -1 if det > 0 else 1
        for i, j in ti.ndrange(nx, ny):
            s = 0
            for k in range(nz):
                s += self.wind[i, j, k]
                self.wind[i, j, k] = s

    @ti.kernel
    def _distance(self, T: ti.types.ndarray(ndim=3), off: ti.types.ndarray(ndim=1)):
        """Union of offset solids: phi = min over triangles of (signed distance - offset)."""
        for I in ti.grouped(self.s):
            self.s[I] = FAR if self.wind[I] <= 0 else -FAR
        for n in range(T.shape[0]):
            a, b, c = [ti.Vector([T[n, m, 0], T[n, m, 1], T[n, m, 2]]) for m in range(3)]
            lo, hi = ti.min(a, b, c) - BAND, ti.max(a, b, c) + BAND
            for i in range(ti.max(0, int(lo[0])), ti.min(self.shape[0], int(hi[0]) + 1)):
                for j in range(ti.max(0, int(lo[1])), ti.min(self.shape[1], int(hi[1]) + 1)):
                    for k in range(ti.max(0, int(lo[2])), ti.min(self.shape[2], int(hi[2]) + 1)):
                        d = _tri(ti.Vector([i, j, k]) + 0.5, a, b, c)
                        if self.wind[i, j, k] <= 0:
                            ti.atomic_min(self.s[i, j, k], d - off[n])
                        else:
                            ti.atomic_max(self.s[i, j, k], -d - off[n])

    @ti.kernel
    def _tags(self, T: ti.types.ndarray(ndim=3), tags: ti.types.ndarray(ndim=1), off: ti.types.ndarray(ndim=1)):
        for I in ti.grouped(self.tag):
            self.tag[I] = 0
        for n in range(T.shape[0]):
            a, b, c = [ti.Vector([T[n, m, 0], T[n, m, 1], T[n, m, 2]]) for m in range(3)]
            lo, hi = ti.min(a, b, c) - BAND, ti.max(a, b, c) + BAND
            for i in range(ti.max(0, int(lo[0])), ti.min(self.shape[0], int(hi[0]) + 1)):
                for j in range(ti.max(0, int(lo[1])), ti.min(self.shape[1], int(hi[1]) + 1)):
                    for k in range(ti.max(0, int(lo[2])), ti.min(self.shape[2], int(hi[2]) + 1)):
                        s = self.s[i, j, k]
                        d = _tri(ti.Vector([i, j, k]) + 0.5, a, b, c)
                        r = d - off[n] if self.wind[i, j, k] <= 0 else -d - off[n]
                        if ti.abs(r - s) < 1e-3:
                            self.tag[i, j, k] = tags[n]
