// A car on a straight: engine power against drag and rolling resistance.
//   m dv/dt = min(mu N_drive, P/v) - 1/2 rho CdA v^2 - Crr (m g + 1/2 rho ClA v^2)
import { CAR, G, RHO } from "./constants.ts";

export interface StraightCar { mass: number; power: number; cdA: number; clA: number; mu?: number }
export const BASE: StraightCar = { mass: CAR.mass, power: CAR.power, cdA: CAR.cdA, clA: CAR.clA };
export const resist = (c: StraightCar, v: number) => 0.5 * RHO * c.cdA * v * v + CAR.crr * (c.mass * G + 0.5 * RHO * c.clA * v * v);
export const thrust = (c: StraightCar, v: number) => Math.min((c.mu ?? CAR.mu0) * CAR.driveShare * (c.mass * G + 0.5 * RHO * c.clA * v * v), c.power / Math.max(v, 1));
export const accel = (c: StraightCar, v: number) => (thrust(c, v) - resist(c, v)) / c.mass;
export function topSpeed(c: StraightCar): number {
  let a = 1, b = 250;
  for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (c.power / m > resist(c, m)) a = m; else b = m; }
  return a;
}
/** Drive a straight from v0. `at` gives the car at each distance, so a wing can open part way along. */
export function run(v0: number, length: number, at: (x: number) => StraightCar, dt = 0.01) {
  const t = [0], x = [0], v = [v0];
  while (x[x.length - 1] < length && t.length < 1e5) {
    const X = x[x.length - 1], V = v[v.length - 1], f = (p: number, q: number) => accel(at(p), q);
    const a1 = f(X, V), a2 = f(X + (V * dt) / 2, V + (a1 * dt) / 2), a3 = f(X + (V * dt) / 2 + (a1 * dt * dt) / 4, V + (a2 * dt) / 2), a4 = f(X + V * dt + (a2 * dt * dt) / 2, V + a3 * dt);
    x.push(X + V * dt + ((a1 + a2 + a3) * dt * dt) / 6); v.push(V + (dt * (a1 + 2 * a2 + 2 * a3 + a4)) / 6); t.push(t[t.length - 1] + dt);
  }
  const n = x.length - 1, s = (length - x[n - 1]) / (x[n] - x[n - 1]);
  return { t, x, v, time: t[n - 1] + s * dt, vEnd: v[n - 1] + s * (v[n] - v[n - 1]) };
}
