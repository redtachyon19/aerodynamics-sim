// Flow past one or more wing sections by the Hess-Smith panel method, with the road as a mirror image.
// Every panel carries a source; every element carries one vortex strength, fixed by the Kutta condition.
// Speeds are in units of the free stream, lengths in units of the main element's chord. y is height above the road.
import { march } from "./boundary.ts";

export type P2 = [number, number];
export interface Element { pts: P2[]; chord: number }             // closed outline, counter-clockwise, starting at the trailing edge

/** NACA 4-digit section turned upside down, so that it pushes down. angle > 0 (degrees) lifts the trailing edge. */
export function naca(camber: number, at: number, thick: number, n: number, chord = 1, angle = 0, le: P2 = [0, 0]): Element {
  const pts: P2[] = [], m = camber, p = at, a = (angle * Math.PI) / 180, half = n >> 1;
  const side = (x: number, up: number): P2 => {
    const yt = 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    const yc = m === 0 ? 0 : x < p ? (m / p ** 2) * (2 * p * x - x * x) : (m / (1 - p) ** 2) * (1 - 2 * p + 2 * p * x - x * x);
    const dy = m === 0 ? 0 : x < p ? ((2 * m) / p ** 2) * (p - x) : ((2 * m) / (1 - p) ** 2) * (p - x), t = Math.atan(dy);
    const X = x - up * yt * Math.sin(t), Y = -(yc + up * yt * Math.cos(t));        // minus: upside down
    return [le[0] + chord * (X * Math.cos(a) - Y * Math.sin(a)), le[1] + chord * (X * Math.sin(a) + Y * Math.cos(a))];
  };
  for (let i = 0; i < half; i++) pts.push(side(0.5 * (1 + Math.cos((Math.PI * i) / half)), -1));      // top surface, back to front
  for (let i = 0; i < half; i++) pts.push(side(0.5 * (1 - Math.cos((Math.PI * i) / half)), 1));       // underside, front to back
  return { pts, chord };
}

export interface Flow {
  els: Element[]; ground: boolean; alpha: number;
  xm: number[]; ym: number[]; tx: number[]; ty: number[]; len: number[]; el: number[]; start: number[];
  q: Float64Array; gam: number[]; vt: number[]; cp: number[];
  cl: number; cdp: number; clEl: number[]; circ: number;           // cl is downforce, positive down, per main chord
}

/** Velocity of a unit source panel from the origin along local x, length L, at local (x, y). */
function unit(x: number, y: number, L: number): P2 {
  const r1 = x * x + y * y, r2 = (x - L) * (x - L) + y * y;
  return [Math.log((r1 + 1e-30) / (r2 + 1e-30)) / (4 * Math.PI), (Math.atan2(y, x - L) - Math.atan2(y, x)) / (2 * Math.PI)];
}

function lu(A: Float64Array, b: Float64Array, n: number): Float64Array {
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(A[i * n + k]) > Math.abs(A[p * n + k])) p = i;
    if (p !== k) { for (let j = k; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[p * n + j]; A[p * n + j] = t; } const t = b[k]; b[k] = b[p]; b[p] = t; }
    for (let i = k + 1; i < n; i++) {
      const f = A[i * n + k] / A[k * n + k];
      if (f === 0) continue;
      for (let j = k; j < n; j++) A[i * n + j] -= f * A[k * n + j];
      b[i] -= f * b[k];
    }
  }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < n; j++) s -= A[i * n + j] * b[j]; b[i] = s / A[i * n + i]; }
  return b;
}

/** alpha (radians) tilts the oncoming air; positive adds downforce. Only meaningful without the road. */
export function solve(els: Element[], ground: boolean, alpha = 0): Flow {
  const xa: number[] = [], ya: number[] = [], xm: number[] = [], ym: number[] = [], tx: number[] = [], ty: number[] = [], len: number[] = [], el: number[] = [], start: number[] = [];
  els.forEach((e, k) => {
    start.push(xm.length);
    e.pts.forEach((p, i) => {
      const r = e.pts[(i + 1) % e.pts.length], dx = r[0] - p[0], dy = r[1] - p[1], L = Math.hypot(dx, dy);
      if (L < 1e-9) return;
      xa.push(p[0]); ya.push(p[1]); xm.push((p[0] + r[0]) / 2); ym.push((p[1] + r[1]) / 2); tx.push(dx / L); ty.push(dy / L); len.push(L); el.push(k);
    });
  });
  start.push(xm.length);
  const n = xm.length, m = n + els.length, A = new Float64Array(m * m), b = new Float64Array(m), At = new Float64Array(n * m), ux = Math.cos(alpha), uy = -Math.sin(alpha);
  for (let i = 0; i < n; i++) {
    const nx = ty[i], ny = -tx[i];
    for (let j = 0; j < n; j++) {
      let sx = 0, sy = 0;                                            // velocity here of a unit source on panel j
      const add = (px: number, py: number, flip: number) => {
        const dx = px - xa[j], dy = py - ya[j];
        const [u, v] = unit(dx * tx[j] + dy * ty[j], -dx * ty[j] + dy * tx[j], len[j]);
        const X = u * tx[j] - v * ty[j], Y = u * ty[j] + v * tx[j];
        return [X, flip * Y, -Y, flip * X];                          // source, then vortex (source turned by 90 degrees)
      };
      let wx = 0, wy = 0;
      if (i === j) { sx = 0.5 * nx; sy = 0.5 * ny; wx = -sy; wy = sx; }
      else [sx, sy, wx, wy] = add(xm[i], ym[i], 1);
      if (ground) { const g = add(xm[i], -ym[i], -1); sx += g[0]; sy += g[1]; wx += g[2]; wy += g[3]; }
      A[i * m + j] = sx * nx + sy * ny; A[i * m + n + el[j]] += wx * nx + wy * ny;
      At[i * m + j] = sx * tx[i] + sy * ty[i]; At[i * m + n + el[j]] += wx * tx[i] + wy * ty[i];
    }
    b[i] = -(ux * nx + uy * ny);
  }
  els.forEach((_, k) => {                                            // Kutta: equal speed on both sides of the trailing edge
    const i = start[k], j = start[k + 1] - 1;
    for (let c = 0; c < m; c++) A[(n + k) * m + c] = At[i * m + c] + At[j * m + c];
    b[n + k] = -(ux * (tx[i] + tx[j]) + uy * (ty[i] + ty[j]));
  });
  const x = lu(A, b, m), vt: number[] = [], cp: number[] = [], clEl = els.map(() => 0);
  let cdp = 0, circ = 0;
  for (let i = 0; i < n; i++) {
    let v = ux * tx[i] + uy * ty[i];
    for (let c = 0; c < m; c++) v += At[i * m + c] * x[c];
    vt.push(v); cp.push(1 - v * v);
    const fx = -cp[i] * ty[i] * len[i], fy = cp[i] * tx[i] * len[i];                // -cp n dl
    clEl[el[i]] += fx * uy - fy * ux; cdp += fx * ux + fy * uy;
    circ += v * len[i];
  }
  return { els, ground, alpha, xm, ym, tx, ty, len, el, start, q: x.slice(0, n), gam: els.map((_, k) => x[n + k]), vt, cp, cl: clEl.reduce((a, c) => a + c, 0), cdp, clEl, circ };
}

export function velocity(f: Flow, x: number, y: number): P2 {
  let u = Math.cos(f.alpha), v = -Math.sin(f.alpha);
  const { xm, ym, tx, ty, len, el, q, gam } = f;
  for (let j = 0; j < xm.length; j++) {
    const ax = xm[j] - (tx[j] * len[j]) / 2, ay = ym[j] - (ty[j] * len[j]) / 2, g = gam[el[j]], s = q[j];
    for (let k = 0; k < (f.ground ? 2 : 1); k++) {
      const fl = k ? -1 : 1, dx = x - ax, dy = fl * y - ay, [a, b] = unit(dx * tx[j] + dy * ty[j], -dx * ty[j] + dy * tx[j], len[j]);
      const X = a * tx[j] - b * ty[j], Y = a * ty[j] + b * tx[j];
      u += s * X - g * Y; v += fl * (s * Y + g * X);
    }
  }
  return [u, v];
}
export function inside(e: Element, x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = e.pts.length - 1; i < e.pts.length; j = i++) {
    const [a, b] = e.pts[i], [p, q] = e.pts[j];
    if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) c = !c;
  }
  return c;
}
export function streamline(f: Flow, x0: number, y0: number, x1: number, h = 0.03): P2[] {
  const out: P2[] = [[x0, y0]];
  let x = x0, y = y0;
  for (let i = 0; i < 600 && x < x1; i++) {
    const [u, v] = velocity(f, x, y), s = Math.hypot(u, v) || 1, [a, b] = velocity(f, x + (u / s) * h * 0.5, y + (v / s) * h * 0.5), r = Math.hypot(a, b) || 1;
    x += (a / r) * h; y += (b / r) * h;
    if (f.els.some((e) => inside(e, x, y)) || (f.ground && y < 0)) break;
    out.push([x, y]);
  }
  return out;
}

export interface Viscous { cd: number; sep: number[]; keep: number[] }   // per element: attached fraction of the suction side, and share of its downforce kept
/** Boundary layers on every surface. re: Reynolds number on the main chord. */
export function viscous(f: Flow, re: number): Viscous {
  let cd = 0;
  const sep: number[] = [], keep: number[] = [];
  f.els.forEach((e, k) => {
    const a = f.start[k], b = f.start[k + 1];
    let st = a + 1;
    // stagnation point: the change of flow direction nearest the leading edge
    let best = Infinity;
    const le = f.xm.slice(a, b).reduce((m, x) => Math.min(m, x), Infinity);
    for (let i = a + 1; i < b; i++) if (f.vt[i - 1] * f.vt[i] <= 0 && f.xm[i] - le < best) { best = f.xm[i] - le; st = i; }
    let attached = 1;
    for (const dir of [1, -1]) {
      const s: number[] = [], u: number[] = [], xs: number[] = [];
      let d = 0;
      for (let i = dir > 0 ? st : st - 1; i >= a && i < b; i += dir) { d += f.len[i] / 2; s.push(d); d += f.len[i] / 2; u.push(Math.max(Math.abs(f.vt[i]), 0.02)); xs.push((f.xm[i] - le) / e.chord); }
      if (s.length < 4) continue;
      const L = march(s, u, 1 / re, Math.sqrt((0.075 * s[0]) / (u[0] * re))), tip = xs.findIndex((x) => x > 0.97), end = tip < 0 ? s.length - 1 : tip, last = L.sep < 0 || L.sep > end ? end : L.sep;   // ideal flow stops dead at the very tip, real flow does not
      cd += 2 * L.theta[last] * u[last] ** ((Math.min(L.H[last], 2.4) + 5) / 2);       // Squire-Young
      if (L.sep >= 0 && L.sep <= end) attached = Math.min(attached, Math.max(0, Math.min(1, xs[L.sep])));
    }
    sep.push(attached); keep.push(((1 + Math.sqrt(attached)) / 2) ** 2);              // Kirchhoff's stalled-wing factor
  });
  return { cd, sep, keep };
}

/** From a section to a real wing of finite span. */
export function finite(cl: number, slope: number, ar: number, plate: number, hOverB: number | null) {
  const arE = ar * (1 + 1.9 * plate);                                                  // endplates (Hoerner); plate = height / span
  const g = hOverB === null ? 1 : (16 * hOverB) ** 2 / (1 + (16 * hOverB) ** 2);         // road weakens the tip vortices (McCormick)
  const K = g / (Math.PI * arE), CL = cl / (1 + slope * K);
  return { CL, CDi: K * CL * CL, arE, alphaI: K * CL };
}
