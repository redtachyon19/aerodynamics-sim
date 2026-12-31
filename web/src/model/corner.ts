// Cornering of a point-mass car on load-sensitive tyres, and a quasi-steady lap.
//   m v^2 / R = mu(N) N,   N = m g + 1/2 rho ClA v^2,   mu = mu0 (N / m g)^-k
import { CAR, G, RHO } from "./constants.ts";
import { type StraightCar } from "./straight.ts";

export const load = (v: number, clA: number, mass = CAR.mass) => mass * G + 0.5 * RHO * clA * v * v;
export const grip = (N: number, mass = CAR.mass, k = CAR.muLoad, mu0 = CAR.mu0) => mu0 * (N / (mass * G)) ** -k * N;
/** Highest steady speed round radius R, m/s. Infinity when grip outgrows the demand at every speed. */
export function cornerSpeed(R: number, clA: number, mass = CAR.mass, k = CAR.muLoad, mu0 = CAR.mu0): number {
  const f = (v: number) => (mass * v * v) / R - grip(load(v, clA, mass), mass, k, mu0);
  let a = 0, b = 400;
  if (f(b) < 0) return Infinity;
  for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (f(m) < 0) a = m; else b = m; }
  return a;
}

export interface Track { name: string; x: number[]; y: number[]; k: number[]; ds: number; length: number }
/** Closed circuit through control points (metres), as a smooth periodic curve resampled at equal steps. */
export function makeTrack(name: string, p: [number, number][], step = 4): Track {
  const n = p.length, fx: number[] = [], fy: number[] = [], fk: number[] = [], sub = 60, D = (t: number) => [-((1 - t) ** 2) / 2, (3 * t * t - 4 * t) / 2, (-3 * t * t + 2 * t + 1) / 2, (t * t) / 2], DD = (t: number) => [1 - t, 3 * t - 2, 1 - 3 * t, t],
    B = (t: number) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
  for (let i = 0; i < n; i++) for (let j = 0; j < sub; j++) {             // uniform cubic B-spline: curvature is continuous
    const q = [0, 1, 2, 3].map((o) => p[(i + o) % n]), dot = (w: number[], e: 0 | 1) => w.reduce((a, c, o) => a + c * q[o][e], 0), t = j / sub, d = D(t), dd = DD(t);
    fx.push(dot(B(t), 0)); fy.push(dot(B(t), 1));
    fk.push((dot(d, 0) * dot(dd, 1) - dot(d, 1) * dot(dd, 0)) / Math.hypot(dot(d, 0), dot(d, 1)) ** 3);
  }
  const s = [0], m = fx.length;
  for (let i = 1; i <= m; i++) s.push(s[i - 1] + Math.hypot(fx[i % m] - fx[i - 1], fy[i % m] - fy[i - 1]));
  const length = s[m], N = Math.round(length / step), ds = length / N, x: number[] = [], y: number[] = [], k: number[] = [];
  for (let i = 0, j = 0; i < N; i++) { while (s[j + 1] < i * ds) j++; const t = (i * ds - s[j]) / (s[j + 1] - s[j]); x.push(fx[j] + t * (fx[(j + 1) % m] - fx[j])); y.push(fy[j] + t * (fy[(j + 1) % m] - fy[j])); k.push(fk[j] + t * (fk[(j + 1) % m] - fk[j])); }
  return { name, x, y, k, ds, length };
}
/** Exact circle, used to check the lap solver. */
export function circle(R: number, N = 400): Track {
  const a = (i: number) => (2 * Math.PI * i) / N, id = Array.from({ length: N }, (_, i) => i);
  return { name: "circle", x: id.map((i) => R * Math.cos(a(i))), y: id.map((i) => R * Math.sin(a(i))), k: id.map(() => 1 / R), ds: (2 * Math.PI * R) / N, length: 2 * Math.PI * R };
}

export interface Lap { v: number[]; time: number; t: number[]; gLat: number[]; gLong: number[]; full: number; top: number; low: number[] }
/** active: share of drag removed on straights (0 = fixed wings). */
export function lap(tr: Track, c: StraightCar, active = 0): Lap {
  const n = tr.k.length, ds = tr.ds, lim = tr.k.map((k) => (Math.abs(k) < 1e-5 ? 200 : Math.min(200, cornerSpeed(1 / Math.abs(k), c.clA, c.mass, CAR.muLoad, c.mu))));
  const spare = (v: number, k: number) => {                          // grip left over for braking or traction, as an acceleration
    const max = grip(load(v, c.clA, c.mass), c.mass, CAR.muLoad, c.mu) / c.mass, lat = v * v * Math.abs(k);
    return max * Math.sqrt(Math.max(0, 1 - (lat / max) ** 2));
  };
  const isOpen = (i: number) => active > 0 && Math.abs(tr.k[i]) < 1 / 900, drag = (v: number, i: number) => (0.5 * RHO * c.cdA * (isOpen(i) ? 1 - active : 1) * v * v + CAR.crr * load(v, c.clA, c.mass)) / c.mass;
  const i0 = lim.indexOf(Math.min(...lim)), v = lim.slice();
  for (let q = 1; q <= n; q++) {                                     // forwards: how fast can it get going
    const a = (i0 + q - 1) % n, b = (i0 + q) % n, drive = Math.min(CAR.driveShare * spare(v[a], tr.k[a]), c.power / c.mass / Math.max(v[a], 5));
    v[b] = Math.min(v[b], Math.sqrt(Math.max(1, v[a] ** 2 + 2 * ds * (drive - drag(v[a], a)))));
  }
  for (let q = 1; q <= n; q++) {                                     // backwards: how late can it brake
    const a = (i0 - q + 1 + n) % n, b = (i0 - q + n) % n;
    v[b] = Math.min(v[b], Math.sqrt(v[a] ** 2 + 2 * ds * (spare(v[a], tr.k[a]) + drag(v[a], a))));
  }
  const t = [0], gLong: number[] = [];
  let full = 0;
  for (let i = 0; i < n; i++) {
    const w = v[(i + 1) % n], a = (w * w - v[i] * v[i]) / (2 * ds);
    t.push(t[i] + (2 * ds) / (v[i] + w)); gLong.push(a / G);
    if (v[i] < lim[i] - 0.3 && a > -0.3) full++;
  }
  return { v, time: t[n], t, gLat: v.map((s, i) => (s * s * tr.k[i]) / G), gLong, full: full / n, top: Math.max(...v), low: tr.k.map((_, i) => (isOpen(i) ? 1 : 0)) };
}
/** Drag that comes with downforce: a fixed part plus a part that grows with its square. Illustrative. */
export const polar = (clA: number) => 0.8 + 0.031 * clA * clA;
export const setup = (clA: number): StraightCar => ({ mass: CAR.mass, power: CAR.power, clA, cdA: polar(clA) });
