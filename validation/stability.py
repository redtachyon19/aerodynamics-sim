"""Choose the collision operator by test, not by taste.

An empty tunnel with a moving road is an exact solution: uniform flow must stay uniform. We add
random velocity noise (1% of U) near the road and see whether it dies away or grows, for each operator
and for decreasing viscosity (inflow Reynolds number per cell).
"""

import warnings

warnings.filterwarnings("ignore", category=SyntaxWarning)
import numpy as np
import taichi as ti

from lbm import solver as S
from lbm.lattice import D3Q19

if __name__ == "__main__":
    S.init()
    U = 0.06
    print("rms velocity error / U after 3000 steps, starting from 1% noise")
    print("| Re per cell | " + " | ".join(("bgk", "trt", "rlb", "rr3")) + " |\n|---|---|---|---|---|")
    rng = np.random.default_rng(1)
    noise = 0.01 * U * rng.standard_normal((40, 12, 16, 3))
    res = {}
    for op in ("bgk", "trt", "rlb", "rr3"):
        s = S.Solver(D3Q19, (40, 12, 16), U, 1.0, cs=0.12, lo=["slip", "road"], hi=["slip", "slip"], wall_u_lo=[0.0, U], collision=op)
        for re in (100, 500, 2000, 20000):
            s.set_nu(U / re)
            s.reset_flow()
            for q in range(19):
                f = s.fa[q].to_numpy()
                s.fa[q].from_numpy((f + 3 * s.w[q] * (noise @ D3Q19.c[q].astype(float))).astype(np.float32))
            s.step(3000)
            m = s.snapshot()[2:-2]
            res[op, re] = float(np.sqrt(np.mean((m[..., 1:] / U - [1, 0, 0]) ** 2)))
    for re in (100, 500, 2000, 20000):
        print(f"| {re} | " + " | ".join(f"{res[op, re]:.1e}" for op in ("bgk", "trt", "rlb", "rr3")) + " |")
