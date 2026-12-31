"""Velocity sets. Everything else in lbm/ is written against these tables."""

from dataclasses import dataclass
from itertools import product

import numpy as np


@dataclass(frozen=True)
class Lattice:
    name: str
    c: np.ndarray  # (Q, D) integer velocities
    w: np.ndarray  # (Q,) weights

    @property
    def D(self) -> int:
        return self.c.shape[1]

    @property
    def Q(self) -> int:
        return self.c.shape[0]

    def _find(self, v) -> int:
        return int(np.nonzero((self.c == v).all(axis=1))[0][0])

    @property
    def opposite(self) -> np.ndarray:
        return np.array([self._find(-v) for v in self.c])

    def mirror(self, axis: int) -> np.ndarray:
        """Index of each velocity after reflection in a plane normal to `axis`."""
        flip = np.ones(self.D, dtype=int)
        flip[axis] = -1
        return np.array([self._find(v * flip) for v in self.c])


def _build(name: str, D: int, weights: dict[int, float]) -> Lattice:
    """All velocities in {-1,0,1}^D whose squared length has a weight."""
    vs = sorted((v for v in product((0, 1, -1), repeat=D) if sum(x * x for x in v) in weights),
                key=lambda v: sum(x * x for x in v))
    c = np.array(vs, dtype=np.int32)
    return Lattice(name, c, np.array([weights[int(v @ v)] for v in c]))


D2Q9 = _build("D2Q9", 2, {0: 4 / 9, 1: 1 / 9, 2: 1 / 36})
D3Q19 = _build("D3Q19", 3, {0: 1 / 3, 1: 1 / 18, 2: 1 / 36})
D3Q27 = _build("D3Q27", 3, {0: 8 / 27, 1: 2 / 27, 2: 1 / 54, 3: 1 / 216})
