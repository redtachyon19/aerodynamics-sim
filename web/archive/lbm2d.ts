// Two-dimensional lattice Boltzmann wind tunnel (D2Q9, two relaxation times, optional Smagorinsky eddy viscosity).
// Air enters on the left; the top and, if asked, the road move with it. Walls are halfway bounce-back.
export const CX = [0, 1, 0, -1, 0, 1, -1, -1, 1], CY = [0, 0, 1, 0, -1, 1, 1, -1, -1], OPP = [0, 3, 4, 1, 2, 7, 8, 5, 6];
export const W = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36];
const MAGIC = 3 / 16;

export class Tunnel2D {
  readonly nx: number; readonly ny: number;
  f: Float32Array; g: Float32Array; solid: Uint8Array; rho: Float32Array; ux: Float32Array; uy: Float32Array;
  u0: number; nu: number; cs: number; road: boolean; t = 0;
  fx = new Float64Array(8); fy = new Float64Array(8);               // force on each body tag from the last step
  constructor(nx: number, ny: number, u0 = 0.1, nu = 0.02, cs = 0, road = true) {
    this.nx = nx; this.ny = ny; this.u0 = u0; this.nu = nu; this.cs = cs; this.road = road;
    const n = nx * ny;
    this.f = new Float32Array(9 * n); this.g = new Float32Array(9 * n); this.solid = new Uint8Array(n);
    this.rho = new Float32Array(n).fill(1); this.ux = new Float32Array(n).fill(u0); this.uy = new Float32Array(n);
    this.reset();
  }
  /** Tags: 0 air, 1-7 bodies, 254 top, 255 road. */
  reset() {
    const { nx, ny, u0, f } = this;
    for (let c = 0; c < nx * ny; c++) {
      this.rho[c] = 1; this.ux[c] = this.solid[c] ? 0 : u0; this.uy[c] = 0;
      for (let i = 0; i < 9; i++) { const cu = 3 * CX[i] * u0; f[9 * c + i] = W[i] * (1 + cu + 0.5 * cu * cu - 1.5 * u0 * u0); }
    }
    for (let x = 0; x < nx; x++) { this.solid[x] = 255; this.solid[(ny - 1) * nx + x] = 254; }
    this.t = 0;
  }
  setBody(tagAt: (x: number, y: number) => number) {
    const { nx, ny } = this;
    for (let y = 1; y < ny - 1; y++) for (let x = 0; x < nx; x++) {
      const c = y * nx + x, was = this.solid[c], now = x > 2 && x < nx - 3 ? tagAt(x + 0.5, y - 0.5) : 0;      // y = 0 is the road surface
      this.solid[c] = now;
      if (was && !now) for (let i = 0; i < 9; i++) this.f[9 * c + i] = W[i];           // uncovered cells start at rest
    }
  }
  step() {
    const { nx, ny, u0, solid, f, g, rho, ux, uy, cs } = this, tp0 = 3 * this.nu + 0.5, off = CX.map((c, i) => 9 * (-c - nx * CY[i]) + i);
    this.fx.fill(0); this.fy.fill(0);
    const h = new Float64Array(9), cs2 = 18 * Math.SQRT2 * cs * cs;
    for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
      const c = y * nx + x;
      if (solid[c]) continue;
      const k = 9 * c;
      h[0] = f[k];
      for (let i = 1; i < 9; i++) {
        const s = solid[c - CX[i] - nx * CY[i]];
        if (!s) { h[i] = f[k + off[i]]; continue; }
        const o = OPP[i], fo = f[k + o];
        h[i] = fo + (s === 254 || (s === 255 && this.road) ? 6 * W[i] * CX[i] * u0 : 0);
        if (s < 8) { this.fx[s] += (fo + h[i]) * CX[o]; this.fy[s] += (fo + h[i]) * CY[o]; }
      }
      const r = h[0] + h[1] + h[2] + h[3] + h[4] + h[5] + h[6] + h[7] + h[8];
      const u = (h[1] + h[5] + h[8] - h[3] - h[6] - h[7]) / r, v = (h[2] + h[5] + h[6] - h[4] - h[7] - h[8]) / r;
      rho[c] = r; ux[c] = u; uy[c] = v;
      const usq = 1.5 * (u * u + v * v);
      let tp = tp0;
      if (cs > 0) {                                                 // eddy viscosity from the local strain
        let pxx = 0, pyy = 0, pxy = 0;
        for (let i = 1; i < 9; i++) {
          const cu = 3 * (CX[i] * u + CY[i] * v), n = h[i] - W[i] * r * (1 + cu + 0.5 * cu * cu - usq);
          pxx += CX[i] * CX[i] * n; pyy += CY[i] * CY[i] * n; pxy += CX[i] * CY[i] * n;
        }
        tp = 0.5 * (tp0 + Math.sqrt(tp0 * tp0 + (cs2 * Math.sqrt(pxx * pxx + pyy * pyy + 2 * pxy * pxy)) / r));
      }
      // thicker air near the inlet and outlet: pressure waves and vortices die there instead of bouncing back
      if (x > nx - 40) tp += ((x - nx + 40) / 40) * 0.5; else if (x < 20) tp += ((20 - x) / 20) * 0.5;
      const wp = 1 / tp, wm = 1 / (0.5 + MAGIC / (tp - 0.5));
      g[k] = h[0] - wp * (h[0] - W[0] * r * (1 - usq));
      relax(g, k, 1, 3, h[1], h[3], 3 * u, r / 9, usq, wp, wm); relax(g, k, 2, 4, h[2], h[4], 3 * v, r / 9, usq, wp, wm);
      relax(g, k, 5, 7, h[5], h[7], 3 * (u + v), r / 36, usq, wp, wm); relax(g, k, 8, 6, h[8], h[6], 3 * (u - v), r / 36, usq, wp, wm);
    }
    for (let y = 1; y < ny - 1; y++) {                              // inlet: fixed speed, pressure from inside; outlet: copy
      const c = y * nx, r = rho[c + 1], cu0 = 1.5 * u0 * u0;
      rho[c] = r; ux[c] = u0; uy[c] = 0;
      for (let i = 0; i < 9; i++) { const cu = 3 * CX[i] * u0; g[9 * c + i] = W[i] * r * (1 + cu + 0.5 * cu * cu - cu0); }
      const e = c + nx - 1, ue = ux[e - 1], ve = uy[e - 1], us = 1.5 * (ue * ue + ve * ve);     // outlet: fixed pressure
      rho[e] = 1; ux[e] = ue; uy[e] = ve;
      for (let i = 0; i < 9; i++) { const cu = 3 * (CX[i] * ue + CY[i] * ve); g[9 * e + i] = W[i] * (1 + cu + 0.5 * cu * cu - us); }
    }
    this.f = g; this.g = f; this.t++;
  }
}
/** Two-relaxation-time collision of a pair of opposite directions. */
function relax(g: Float32Array, k: number, i: number, o: number, a: number, b: number, cu: number, w: number, usq: number, wp: number, wm: number) {
  const dp = wp * (0.5 * (a + b) - w * (1 + 0.5 * cu * cu - usq)), dm = wm * (0.5 * (a - b) - w * cu);
  g[k + i] = a - dp - dm; g[k + o] = b - dp + dm;
}
