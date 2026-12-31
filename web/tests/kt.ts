import type { Element, P2 } from "../src/model/airfoil.ts";
/** Karman-Trefftz section: exact potential flow from a conformal map. Returned upside down, like naca(). */
export function kt(N: number, alpha: number) {
  const n = 2 - (12 * Math.PI) / 180 / Math.PI, mx = -0.08, my = 0.08, R = Math.hypot(1 - mx, my), beta = Math.asin(my / R), pts: P2[] = [], V: number[] = [];
  type C = [number, number];
  const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]], div = (a: C, b: C): C => { const d = b[0] ** 2 + b[1] ** 2; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
  const pow = (a: C, e: number): C => { const r = Math.hypot(...a) ** e, t = Math.atan2(a[1], a[0]) * e; return [r * Math.cos(t), r * Math.sin(t)]; };
  const z = (t: number) => { const s: C = [mx + R * Math.cos(t), my + R * Math.sin(t)], w = pow(div([s[0] - 1, s[1]], [s[0] + 1, s[1]]), n); return { s, w, z: mul([n, 0], div([1 + w[0], w[1]], [1 - w[0], -w[1]])) }; };
  const speed = (t: number) => {
    const { s, w } = z(t), surf = Math.abs(2 * Math.sin(t - alpha) + 2 * Math.sin(alpha + beta));
    const dz = div(mul([4 * n * n, 0], w), mul(mul([1 - w[0], -w[1]], [1 - w[0], -w[1]]), [s[0] ** 2 - s[1] ** 2 - 1, 2 * s[0] * s[1]]));
    return surf / Math.hypot(...dz);
  };
  for (let i = 0; i < N; i++) { const t = -beta + (2 * Math.PI * i) / N, q = z(t + 1e-9 * (i === 0 ? 1 : 0)).z; pts.push([q[0], -q[1]]); V.push(speed(t + Math.PI / N)); }
  const xs = pts.map((p) => p[0]), c = Math.max(...xs) - Math.min(...xs);
  return { el: { pts: [pts[0], ...pts.slice(1).reverse()], chord: c } as Element, V: V.reverse(), cl: (8 * Math.PI * R * Math.sin(alpha + beta)) / c };
}

