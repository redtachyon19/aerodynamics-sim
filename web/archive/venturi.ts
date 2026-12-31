// The floor as a channel: inlet, throat, diffuser. One-dimensional flow outside a boundary layer on the floor.
//   d(Q)/dx = 2 Cd h u_in      air sucked in under the edges, u_in = U sqrt(-Cp)
//   u = Q / (w (h - delta*))   Cp = 1 - (u/U)^2     exit pressure = pressure behind the car
// The layer follows Head's method, so the diffuser stalls by itself when the pressure rise is too steep.
import { H_SEP, cfLT, h1OfH, hOfH1 } from "./boundary.ts";
import { NU, RHO } from "./constants.ts";

/** h: ride height; roof: height of the tunnel roof above the floor's lowest edge (0 for a flat floor). */
export interface Floor { h: number; roof: number; angle: number; diffuser: number; leak: number; speed: number; base: number; length: number; width: number; inlet: number }
export const FLOOR: Floor = { h: 0.04, roof: 0.03, angle: 7, diffuser: 0.9, leak: 0.5, speed: 70, base: -0.15, length: 3.0, width: 1.4, inlet: 0.09 };
export interface FloorFlow { x: number[]; h: number[]; u: number[]; cp: number[]; disp: number[]; sep: number; force: number; clA: number; mass: number[] }

export function gap(f: Floor, x: number): number {
  const li = 0.35, s = Math.min(1, x / li), lip = f.inlet * (1 - s) ** 2, xd = x - (f.length - f.diffuser), t = Math.tan((f.angle * Math.PI) / 180), r = 0.15;
  return f.h + f.roof + lip + (xd <= 0 ? 0 : xd < r ? (t * xd * xd) / (2 * r) : t * (xd - r / 2));   // short bend into the diffuser
}

/** March speed and boundary layer together from the inlet, and pick the inlet speed that meets the pressure behind the car. */
export function floorFlow(f: Floor, viscous = true, n = 401): FloorFlow {
  const x = Array.from({ length: n }, (_, i) => (f.length * i) / (n - 1)), h = x.map((v) => gap(f, v)), dx = x[1];
  const target = Math.sqrt(1 - f.base), nu = NU / f.speed, edge = (2 * 0.6 * f.leak * f.h) / f.width;     // speeds in units of the car's
  const go = (u0: number) => {
    const u = [u0], disp = [0];
    let sep = -1, th = 1.2e-4, H1 = h1OfH(1.4), U = u0;
    if (viscous) disp[0] = 1.4 * th;
    for (let i = 1; i < n; i++) {
      const dh = (h[i] - h[i - 1]) / dx, m = 4, d = dx / m;
      const rhs = (xi: number, t: number, a: number, v: number): [number, number, number] => {
        const H = hOfH1(a), e = h[i - 1] + dh * xi - (viscous ? H * t : 0), s = v * v - 1, qx = (edge * Math.sign(s) * Math.sqrt(Math.abs(s))) / (e * v);
        if (!viscous) return [0, 0, v * (qx - dh / e)];
        const A = cfLT(H, (v * t) / nu) / 2, B = (H + 2) * t, C = (0.0306 * Math.max(a - 3, 0.02) ** -0.6169 - a * A) / t, D = a * (B / t - 1);
        const dH = (hOfH1(a * 1.0005) - hOfH1(a * 0.9995)) / (a * 0.001), P = H * A + t * dH * C, R = -H * B + t * dH * D;
        const g = (qx - (dh - P) / e) / (1 - R / e);                      // g = (du/dx) / u, with the layer's own growth included
        return [A - B * g, C + D * g, v * g];
      };
      for (let k = 0; k < m && sep < 0; k++) {
        const p = rhs(k * d, th, H1, U), q = rhs((k + 0.5) * d, th + (p[0] * d) / 2, Math.max(H1 + (p[1] * d) / 2, 3.33), U + (p[2] * d) / 2);
        th = Math.max(th + q[0] * d, 1e-7); H1 = Math.min(Math.max(H1 + q[1] * d, 3.33), 60); U += q[2] * d;
        if (viscous && hOfH1(H1) > H_SEP) sep = i;                        // past separation the jet no longer widens: speed stays put
      }
      u.push(U); disp.push(viscous ? hOfH1(H1) * th : 0);
    }
    return { u, disp, sep };
  };
  let a = 0.02, b = 3;
  for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (go(m).u[n - 1] < target) a = m; else b = m; }
  const { u, disp, sep } = go(a), cp = u.map((v) => 1 - v * v);
  let s = 0;
  for (let i = 1; i < n; i++) s += (-(cp[i] + cp[i - 1]) / 2) * dx * f.width;
  return { x, h, u, cp, disp, sep, clA: s, force: 0.5 * RHO * f.speed ** 2 * s, mass: u.map((v, i) => v * (h[i] - disp[i]) * f.width * f.speed * RHO) };
}
