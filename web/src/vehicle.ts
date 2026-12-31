// Heave-and-pitch vehicle model: a port of vehicle/heave_pitch.py and vehicle/aero.py:TableMap.
// Same states, same equations, same fixed-step RK4. vehicle/tests/test_ts_parity.py compares the two.

export interface Axle { k_s: number; c_s: number; k_t: number; m_u: number; h_static: number; h_bump: number; k_bump: number }
export interface AeroTable { mean: number[]; rake: number[]; front: number[][]; rear: number[][] }
export interface Params {
  m_s: number; I_y: number; a: number; b: number; rho: number;
  front: Axle; rear: Axle; aero: AeroTable; kappa: number; length: number;
  lagOn: boolean; bumpOn: boolean;
}

export const Z = 0, TH = 1, VZ = 2, VTH = 3, UF = 4, VUF = 5, UR = 6, VUR = 7, FF = 8, FR = 9;
export const N = 10;

function slopes(x: number[], y: number[]): number[] {
  const n = x.length, h: number[] = [], d: number[] = [];
  for (let i = 0; i < n - 1; i++) { h.push(x[i + 1] - x[i]); d.push((y[i + 1] - y[i]) / h[i]); }
  const m = new Array<number>(n).fill(0);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] > 0) {
      const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return m;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
function cell(x: number[], v: number): number {
  let i = 0;
  while (i < x.length - 2 && v >= x[i + 1]) i++;
  return i;
}

/** Interpolator for any quantity tabulated on (mean ride height, rake). */
export class Table {
  private cols: { y: number[]; m: number[] }[];
  private mean: number[];
  private rake: number[];
  constructor(mean: number[], rake: number[], tab: number[][]) {
    this.mean = mean; this.rake = rake;
    this.cols = rake.map((_, j) => { const y = tab.map((r) => r[j]); return { y, m: slopes(mean, y) }; });
  }
  at(h: number, r: number): number {
    const x = this.mean, hc = clamp(h, x[0], x[x.length - 1]), i = cell(x, hc);
    const rc = clamp(r, this.rake[0], this.rake[this.rake.length - 1]), j = cell(this.rake, rc);
    const L = x[i + 1] - x[i], t = (hc - x[i]) / L, t2 = t * t, t3 = t2 * t;
    const v = (q: number) => {
      const { y, m } = this.cols[q];
      return y[i] * (2 * t3 - 3 * t2 + 1) + y[i + 1] * (3 * t2 - 2 * t3) + m[i] * L * (t3 - 2 * t2 + t) + m[i + 1] * L * (t3 - t2);
    };
    const s = (rc - this.rake[j]) / (this.rake[j + 1] - this.rake[j]);
    return v(j) + s * (v(j + 1) - v(j));
  }
}

export class Vehicle {
  front: Table; rear: Table;
  p: Params;
  constructor(p: Params) {
    this.p = p;
    const t = p.aero;
    this.front = new Table(t.mean, t.rake, t.front);
    this.rear = new Table(t.mean, t.rake, t.rear);
  }

  heights(y: ArrayLike<number>): [number, number] {
    const p = this.p;
    return [p.front.h_static + y[Z] + p.a * y[TH], p.rear.h_static + y[Z] - p.b * y[TH]];
  }
  loads(V: number, hf: number, hr: number): [number, number] {
    const q = 0.5 * this.p.rho * V * V, m = 0.5 * (hf + hr), r = hr - hf;
    return [q * this.front.at(m, r), q * this.rear.at(m, r)];
  }
  tau(V: number): number { return (this.p.kappa * this.p.length) / Math.max(V, 1); }

  rhs(V: number, y: ArrayLike<number>, d: Float64Array): void {
    const p = this.p, f = p.front, r = p.rear;
    const [hf, hr] = this.heights(y);
    const sf = y[Z] + p.a * y[TH], sr = y[Z] - p.b * y[TH];
    const vf = y[VZ] + p.a * y[VTH], vr = y[VZ] - p.b * y[VTH];
    const Pf = -f.k_s * (sf - y[UF]) - f.c_s * (vf - y[VUF]);
    const Pr = -r.k_s * (sr - y[UR]) - r.c_s * (vr - y[VUR]);
    const Bf = p.bumpOn ? f.k_bump * Math.max(f.h_bump - hf, 0) : 0;
    const Br = p.bumpOn ? r.k_bump * Math.max(r.h_bump - hr, 0) : 0;
    const [qf, qr] = this.loads(V, hf, hr);
    const Nf = Pf + Bf - (p.lagOn ? y[FF] : qf), Nr = Pr + Br - (p.lagOn ? y[FR] : qr);
    d[Z] = y[VZ]; d[VZ] = (Nf + Nr) / p.m_s;
    d[TH] = y[VTH]; d[VTH] = (p.a * Nf - p.b * Nr) / p.I_y;
    d[UF] = y[VUF]; d[VUF] = (-Pf - f.k_t * y[UF]) / f.m_u;
    d[UR] = y[VUR]; d[VUR] = (-Pr - r.k_t * y[UR]) / r.m_u;
    const tau = this.tau(V);
    d[FF] = p.lagOn ? (qf - y[FF]) / tau : 0;
    d[FR] = p.lagOn ? (qr - y[FR]) / tau : 0;
  }

  private k = [0, 1, 2, 3].map(() => new Float64Array(N));
  private tmp = new Float64Array(N);
  step(V: number, y: Float64Array, dt: number): void {
    const [k1, k2, k3, k4] = this.k, t = this.tmp;
    this.rhs(V, y, k1);
    for (let i = 0; i < N; i++) t[i] = y[i] + 0.5 * dt * k1[i];
    this.rhs(V, t, k2);
    for (let i = 0; i < N; i++) t[i] = y[i] + 0.5 * dt * k2[i];
    this.rhs(V, t, k3);
    for (let i = 0; i < N; i++) t[i] = y[i] + dt * k3[i];
    this.rhs(V, t, k4);
    for (let i = 0; i < N; i++) y[i] += (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  }

  /** Static equilibrium by damped Newton on the two axle displacements, starting from `guess`. */
  equilibrium(V: number, guess: [number, number] = [0, 0]): Float64Array | null {
    const p = this.p, kf = (p.front.k_s * p.front.k_t) / (p.front.k_s + p.front.k_t), kr = (p.rear.k_s * p.rear.k_t) / (p.rear.k_s + p.rear.k_t);
    const res = (sf: number, sr: number): [number, number] => {
      const hf = p.front.h_static + sf, hr = p.rear.h_static + sr, [Ff, Fr] = this.loads(V, hf, hr);
      const Bf = p.bumpOn ? p.front.k_bump * Math.max(p.front.h_bump - hf, 0) : 0, Br = p.bumpOn ? p.rear.k_bump * Math.max(p.rear.h_bump - hr, 0) : 0;
      return [-kf * sf + Bf - Ff, -kr * sr + Br - Fr];
    };
    let [sf, sr] = guess;
    for (let it = 0; it < 80; it++) {
      const [r0, r1] = res(sf, sr);
      if (Math.abs(r0) + Math.abs(r1) < 1e-6) break;
      const e = 1e-7, [a0, a1] = res(sf + e, sr), [b0, b1] = res(sf, sr + e);
      const a = (a0 - r0) / e, b = (b0 - r0) / e, c = (a1 - r1) / e, d = (b1 - r1) / e, det = a * d - b * c;
      let dx = -(d * r0 - b * r1) / det, dy = -(a * r1 - c * r0) / det;
      const lim = 0.003 / Math.max(0.003, Math.abs(dx), Math.abs(dy));
      dx *= lim; dy *= lim;
      sf += dx; sr += dy;
      if (it === 79) return null;
    }
    const y = new Float64Array(N), L = p.a + p.b;
    y[Z] = (p.b * sf + p.a * sr) / L; y[TH] = (sf - sr) / L;
    y[UF] = (p.front.k_s * sf) / (p.front.k_s + p.front.k_t);
    y[UR] = (p.rear.k_s * sr) / (p.rear.k_s + p.rear.k_t);
    if (p.lagOn) [y[FF], y[FR]] = this.loads(V, p.front.h_static + sf, p.rear.h_static + sr);
    return y;
  }

  /** Largest real part of the eigenvalues of the linearized model at y (1/s): > 0 means a disturbance grows. */
  growthRate(V: number, y: Float64Array): number {
    const n = this.p.lagOn ? N : 8, J = new Float64Array(n * n);
    const sc = [1e-3, 1e-3, 1e-2, 1e-2, 1e-3, 1e-2, 1e-3, 1e-2, 1e3, 1e3], up = new Float64Array(N), dn = new Float64Array(N), t = Float64Array.from(y);
    for (let j = 0; j < n; j++) {
      const e = 1e-5 * sc[j];
      t[j] = y[j] + e; this.rhs(V, t, up); t[j] = y[j] - e; this.rhs(V, t, dn); t[j] = y[j];
      for (let i = 0; i < n; i++) J[i * n + j] = ((up[i] - dn[i]) / (2 * e)) * (sc[j] / sc[i]);
    }
    // exp(J h) by Taylor series, then repeated squaring: ||exp(J T)|| ~ exp(max Re(lambda) T) for large T.
    const mul = (A: Float64Array, B: Float64Array) => {
      const C = new Float64Array(n * n);
      for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) { const a = A[i * n + k]; for (let j = 0; j < n; j++) C[i * n + j] += a * B[k * n + j]; }
      return C;
    };
    const h = 5e-4;
    let E = new Float64Array(n * n), T = new Float64Array(n * n);
    for (let i = 0; i < n; i++) E[i * n + i] = T[i * n + i] = 1;
    const Jh = J.map((v) => v * h);
    for (let k = 1; k <= 8; k++) { T = mul(T, Jh).map((v) => v / k); E = E.map((v, i) => v + T[i]); }
    let log = 0, time = h, prev = 0, g = 0;
    for (let s = 0; s < 24; s++) {
      E = mul(E, E); log *= 2; time *= 2;
      let nrm = 0;
      for (const v of E) nrm += v * v;
      nrm = Math.sqrt(nrm);
      E = E.map((v) => v / nrm); log += Math.log(nrm);
      if (s === 22) prev = log;
      g = s === 23 ? (log - prev) / (time / 2) : log / time;     // difference removes the constant in the norm
    }
    return g;
  }

  /** Follow the equilibrium up from rest and report the growth rate at each speed. */
  scan(speeds: number[]): { V: number; hf: number; hr: number; growth: number }[] {
    const out = [];
    let g: [number, number] = [0, 0];
    for (const V of speeds) {
      const y = this.equilibrium(V, g);
      if (!y) break;
      const [hf, hr] = this.heights(y);
      g = [hf - this.p.front.h_static, hr - this.p.rear.h_static];
      out.push({ V, hf, hr, growth: this.growthRate(V, y) });
    }
    return out;
  }
}
